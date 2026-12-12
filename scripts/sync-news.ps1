<#
.SYNOPSIS
  Synchronizes verified news from vk.com/mosg_mining (via VK API) and zabgu.ru into data/news-feed.js.
.USAGE
  .\scripts\sync-news.ps1 [-DownloadImages] [-Touch]
  Optional environment variable: $env:VK_SERVICE_TOKEN
#>
[CmdletBinding()]
param(
    [switch]$DownloadImages,
    [switch]$Touch
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
$FeedPath = Join-Path $Root 'data\news-feed.js'
$ImgDir = Join-Path $Root 'assets\img\news'
$GalleryDir = Join-Path $Root 'assets\img\gallery'
$FeedPrefix = 'window.GA_NEWS_FEED = '
$MaxItems = 15
$MaxGalleryItems = 6
$GalleryMaxWidth = 960
$NewsMaxWidth = 1080
$JpegQuality = 78
$MaxZabguDetailProbes = 8
$ZabguFreshDays = 14
$ImageExts = @('.jpg', '.jpeg', '.png', '.webp')
$VkDomain = 'mosg_mining'
$VkOwnerId = '-106344971'
$ZabguBase = 'https://zabgu.ru'
$UserAgent = 'ZabguMiningAcademySync/1.0 (+https://zabgu.ru)'

$RuMonthsGen = @{
    1 = 'января'; 2 = 'февраля'; 3 = 'марта'; 4 = 'апреля'; 5 = 'мая'; 6 = 'июня'
    7 = 'июля'; 8 = 'августа'; 9 = 'сентября'; 10 = 'октября'; 11 = 'ноября'; 12 = 'декабря'
}

$ZabguMonths = @{
    'ЯНВ' = 1; 'ФЕВ' = 2; 'МАР' = 3; 'АПР' = 4; 'МАЙ' = 5; 'МАЯ' = 5
    'ИЮН' = 6; 'ИЮЛ' = 7; 'АВГ' = 8; 'СЕН' = 9; 'ОКТ' = 10; 'НОЯ' = 11; 'ДЕК' = 12
}

$MiningRegex = '(?i)(горн(?:ая|ой|ую|ый|ого|ое|ых|ым|ом|як|оруд|одоб)|горнопромышл|мосг|недропольз|рудник|карьер|маркшейд|обогащен|геолог|удокан|быстрин|ппгхо|приаргунск|росатом\s*недр|хиагд|мангазе|норникел|харанорск|золото\s+дельмачик|геомикс|case-in|металлы\s+будущ|минеральн(?:ое|ого)\s+сырь|авдеев|шумилов)'
$CareerRegex = '(?i)(ваканс|карьер|практик|стажировк|трудоустр|работодател|день\s+карьер|набор)'
$PartnerRegex = '(?i)(быстрин|удокан|росатом|ппгхо|хиагд|мангазе|алрос|суэк|ареал|highland|micromine|полюс|соглашен|базов(?:ая|ую)\s+кафедр|партн[её]р)'
$ScienceRegex = '(?i)(наук|конференц|case-in|кейс|рнф|грант|исследован|металлы\s+будущ|лаборатор|ноц|компас|форум|приоритет)'
$GalSportRegex = '(?i)(спорт|спартакиад|волейбол|баскетбол|дартс|турнир|залинг|футбол|матч|соревнован|гонк|туризм)'
$GalCultureRegex = '(?i)(хор|концерт|сцен|снег|варвар|творч|музык|танц|фестивал|песн|выступлен)'
$GalTechRegex = '(?i)(?:(?<![А-Яа-яЁёA-Za-z0-9_])ит(?![А-Яа-яЁёA-Za-z0-9_])|имк|наук|case-in|компас|чемпионат|музей|инженер|игр|хакатон|цифров|лаборатор)'
$GalPosterRegex = '(?i)(приглашае|жд[её]м\s+вас|регистрац|запись\s+открыта|открыт\s+набор|анонс|афиш|успей|приходи|начало\s+в\s+\d|состоится|вход\s+свободн|открытк|поздравля|ищет\s+(?:добрых\s+)?хозяев|отдадим|пристро)'
$GalPetRegex = '(?i)(ищет\s+(?:добрых\s+)?хозяев|отдадим|пристро)'

function Get-GalleryCategory([string]$Text) {
    if ($Text -match $GalSportRegex) { return 'Спорт' }
    if ($Text -match $GalCultureRegex) { return 'Творчество и Хор' }
    if ($Text -match $GalTechRegex) { return 'ИТ и наука' }
    return 'Общежитие и традиции'
}

function Format-RuDate([datetime]$Dt) {
    return "$($Dt.Day) $($RuMonthsGen[$Dt.Month]) $($Dt.Year)"
}

function Truncate-Words([string]$Text, [int]$MaxLen) {
    $clean = [regex]::Replace(($Text -replace '\s+', ' '), '\s+', ' ').Trim()
    if ($clean.Length -le $MaxLen) { return $clean }
    $sub = $clean.Substring(0, $MaxLen - 1)
    $lastSpace = $sub.LastIndexOf(' ')
    if ($lastSpace -gt 20) { $sub = $sub.Substring(0, $lastSpace) }
    return ($sub.TrimEnd(' ', ',', ';', ':', '-') + '…')
}

function Strip-Html([string]$Raw) {
    if (-not $Raw) { return '' }
    $t = [regex]::Replace($Raw, '(?i)<br\s*/?>', "`n")
    $t = [regex]::Replace($t, '(?i)</p\s*>', "`n")
    $t = [regex]::Replace($t, '<[^>]+>', ' ')
    $t = [System.Net.WebUtility]::HtmlDecode($t) -replace [char]0x00A0, ' '
    $t = [regex]::Replace($t, '[ \t\r\f\v]+', ' ')
    $t = [regex]::Replace($t, '\n\s*\n+', "`n")
    return $t.Trim()
}

function Clean-VkText([string]$Text) {
    if (-not $Text) { return '' }
    $t = [regex]::Replace($Text, '\[(?:club|public|id|https?://)[^|\]]+\|([^\]]+)\]', '$1')
    $t = $t -replace "`r`n?", "`n"
    $lines = @()
    foreach ($line in ($t -split "`n")) {
        $c = ($line -replace '\s+', ' ').Trim()
        if ($c -and ($c -notmatch '^(?:#[\w\p{IsCyrillic}]+\s*)+$')) {
            $lines += $c
        }
    }
    return ($lines -join "`n").Trim()
}

function Get-Category([string]$Text) {
    if ($Text -match $CareerRegex) { return 'Карьера' }
    if ($Text -match $PartnerRegex) { return 'Партнёры' }
    if ($Text -match $ScienceRegex) { return 'Наука' }
    return 'Студенты'
}

function Get-CanonicalKey([string]$Url) {
    $u = [System.Net.WebUtility]::HtmlDecode($Url).Trim()
    if ($u -match 'wall(-?\d+_\d+)') {
        return "vk:wall$($Matches[1])"
    }
    if ($u -match 'open_news\.php\?[^#]*\bquery=([^&]+)') {
        $slug = [uri]::UnescapeDataString(($Matches[1] -replace '\+', ' ')).Trim().ToLowerInvariant()
        return "zabgu:$slug"
    }
    return $u.ToLowerInvariant()
}

function Invoke-Utf8Get([string]$Url) {
    $wc = New-Object System.Net.WebClient
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $wc.Headers.Add('User-Agent', $UserAgent)
    try {
        return $wc.DownloadString($Url)
    } finally {
        $wc.Dispose()
    }
}

function Invoke-BytesGet([string]$Url) {
    $wc = New-Object System.Net.WebClient
    $wc.Headers.Add('User-Agent', $UserAgent)
    try {
        return $wc.DownloadData($Url)
    } finally {
        $wc.Dispose()
    }
}

function Resolve-ZabguUrl([string]$RelOrAbs) {
    $baseUri = [Uri]"$ZabguBase/php/"
    $decoded = [System.Net.WebUtility]::HtmlDecode($RelOrAbs).Trim()
    return ([Uri]::new($baseUri, $decoded)).AbsoluteUri
}

function Load-Feed {
    if (-not (Test-Path $FeedPath)) {
        return [pscustomobject]@{
            updatedAt    = ''
            updatedLabel = ''
            sources      = @('vk.com/mosg_mining', 'zabgu.ru')
            items        = @()
            gallery      = @()
        }
    }
    $raw = [System.IO.File]::ReadAllText($FeedPath, [System.Text.Encoding]::UTF8).Trim()
    if ($raw.StartsWith($FeedPrefix)) { $raw = $raw.Substring($FeedPrefix.Length).Trim() }
    if ($raw.EndsWith(';')) { $raw = $raw.Substring(0, $raw.Length - 1).Trim() }
    $obj = $raw | ConvertFrom-Json
    if (-not ($obj.PSObject.Properties['gallery'])) {
        $obj | Add-Member -NotePropertyName gallery -NotePropertyValue @() -Force
    }
    return $obj
}

function Save-Feed($FeedObj) {
    $json = $FeedObj | ConvertTo-Json -Depth 10
    $content = "$FeedPrefix$json;`n"
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($FeedPath, $content, $utf8NoBom)
}

function Get-ZabguDetail([string]$DetailUrl, [string]$FallbackTitle) {
    try {
        $doc = Invoke-Utf8Get $DetailUrl
    } catch {
        $note = 'Подробная информация опубликована на официальном портале ЗабГУ (zabgu.ru).'
        return @{ Title = $FallbackTitle; Summary = $note; Details = $note }
    }

    $title = $FallbackTitle
    foreach ($pat in @('(?is)<h1[^>]*>(.*?)</h1>', '(?is)<div[^>]+class=["''][^"'']*headline[^"'']*["''][^>]*>(.*?)</div>')) {
        if ($doc -match $pat) {
            $cand = Strip-Html $Matches[1]
            if ($cand.Length -gt $title.TrimEnd('.').Length -and $cand.Length -ge 12) {
                $title = Truncate-Words $cand 130
                break
            }
        }
    }

    $paras = @()
    foreach ($pm in [regex]::Matches($doc, '(?is)<p[^>]*>(.*?)</p>')) {
        $txt = Strip-Html $pm.Groups[1].Value
        if ($txt.Length -lt 45) { continue }
        if ($txt -match '(©|Версия для слабовидящих|Поделиться|Все новости|Приёмная комиссия|Политика конфиденциальности)') { continue }
        $paras += $txt
        if (($paras -join ' ').Length -ge 900) { break }
    }

    if ($paras.Count -eq 0) {
        $note = 'Новость опубликована на официальном портале ЗабГУ (zabgu.ru).'
        return @{ Title = $title; Summary = $note; Details = $note }
    }

    return @{
        Title   = $title
        Summary = (Truncate-Words $paras[0] 210)
        Details = (Truncate-Words ($paras -join ' ') 900)
    }
}

function Get-VkPhotoUrl($Attachments, [int]$MaxPrefWidth = 1080) {
    foreach ($att in @($Attachments)) {
        if ($att.type -eq 'photo' -and $att.photo -and $att.photo.sizes) {
            $sizes = @($att.photo.sizes)
            $pref = @($sizes | Where-Object { ([int]$_.width) -gt 0 -and ([int]$_.width) -le $MaxPrefWidth } | Sort-Object { [int]$_.width } -Descending)
            $chosen = if ($pref.Count -gt 0) { $pref[0] } else { ($sizes | Sort-Object { [int]$_.width } | Select-Object -First 1) }
            if ($chosen -and $chosen.url) {
                return [string]$chosen.url
            }
        }
    }
    return $null
}

function Get-VkWallPosts([int]$Count = 25) {
    $token = ($env:VK_SERVICE_TOKEN + '').Trim()
    if (-not $token) {
        Write-Host '[VK] Токен VK_SERVICE_TOKEN не задан — пропуск синхронизации ВКонтакте.'
        return @()
    }

    $url = "https://api.vk.com/method/wall.get?domain=$VkDomain&count=$Count&v=5.199&access_token=$([uri]::EscapeDataString($token))"
    try {
        $payload = (Invoke-Utf8Get $url) | ConvertFrom-Json
    } catch {
        Write-Warning "[VK] Ошибка запроса VK API: $($_.Exception.Message)"
        return @()
    }

    if ($payload.error) {
        Write-Warning "[VK] Ошибка VK API: $($payload.error.error_msg)"
        return @()
    }

    return ,@($payload.response.items)
}

function Build-VkNewsItems($Posts, [System.Collections.Generic.HashSet[string]]$ExistingKeys) {
    $results = @()
    foreach ($post in @($Posts)) {
        if ($post.marked_as_ads -eq 1 -or -not $post.id) { continue }
        $sourceUrl = "https://vk.com/wall${VkOwnerId}_$($post.id)"
        if ($ExistingKeys.Contains((Get-CanonicalKey $sourceUrl))) { continue }

        $rawText = ($post.text + '').Trim()
        $atts = $post.attachments
        if (-not $rawText -and $post.copy_history -and $post.copy_history.Count -gt 0) {
            $rawText = ($post.copy_history[0].text + '').Trim()
            if (-not $atts) { $atts = $post.copy_history[0].attachments }
        }

        $cleaned = Clean-VkText $rawText
        if ($cleaned.Length -lt 25) { continue }

        $lines = $cleaned -split "`n"
        $headLine = [regex]::Replace($lines[0], '^[^\p{L}\p{N}«"]+', '').Trim()
        if (-not $headLine) { $headLine = $lines[0] }
        $title = Truncate-Words $headLine 115
        $body = if ($lines.Count -gt 1) { ($lines[1..($lines.Count - 1)] -join ' ').Trim() } else { $cleaned }
        $summary = Truncate-Words $body 210
        $details = Truncate-Words ($cleaned -replace "`n", ' ') 900

        $photoUrl = Get-VkPhotoUrl $atts $NewsMaxWidth
        $epoch = [datetimeoffset]::FromUnixTimeSeconds([int64]$post.date).ToOffset([timespan]::FromHours(9)).DateTime
        $imgSrc = if ($photoUrl) { $photoUrl } else { 'assets/img/mosg-hardhats.jpg' }

        $results += [pscustomobject]@{
            id          = "vk-$($post.id)"
            isoDate     = $epoch.ToString('yyyy-MM-dd')
            date        = Format-RuDate $epoch
            category    = Get-Category $cleaned
            title       = $title
            summary     = $summary
            details     = $details
            image       = [pscustomobject]@{
                src         = $imgSrc
                fallbackSrc = $imgSrc
                alt         = $title
            }
            sourceLabel = "МОСГ ВК (wall${VkOwnerId}_$($post.id))"
            sourceUrl   = $sourceUrl
        }
    }

    Write-Host "[VK] Получено новых релевантных записей: $($results.Count)"
    return ,$results
}

function Get-VkGalleryPhotoInfo($Attachments, [int]$MaxPrefWidth = 1080) {
    $cands = @()
    foreach ($att in @($Attachments)) {
        if ($att.type -eq 'photo' -and $att.photo -and $att.photo.sizes) {
            $sizes = @($att.photo.sizes)
            $pref = @($sizes | Where-Object { ([int]$_.width) -gt 0 -and ([int]$_.width) -le $MaxPrefWidth } | Sort-Object { [int]$_.width } -Descending)
            $chosen = if ($pref.Count -gt 0) { $pref[0] } else { ($sizes | Sort-Object { [int]$_.width } | Select-Object -First 1) }
            if ($chosen -and $chosen.url) {
                $cands += [pscustomobject]@{
                    Url    = [string]$chosen.url
                    Width  = [int]($chosen.width)
                    Height = [int]($chosen.height)
                }
            }
        }
    }
    if ($cands.Count -eq 0) {
        return @{ Url = $null; Width = 0; Height = 0; Count = 0 }
    }
    foreach ($c in $cands) {
        if ($c.Width -gt 0 -and $c.Height -gt 0 -and $c.Width -gt $c.Height) {
            return @{ Url = $c.Url; Width = $c.Width; Height = $c.Height; Count = $cands.Count }
        }
    }
    return @{ Url = $cands[0].Url; Width = $cands[0].Width; Height = $cands[0].Height; Count = $cands.Count }
}

function Test-LiveGalleryPost($Post, [string]$CleanedText, [int]$PhotoCount, [int]$Width, [int]$Height) {
    if ($PhotoCount -le 0) { return $false }
    if ($CleanedText -match $GalPetRegex) { return $false }
    if ($PhotoCount -ge 2) { return $true }
    if ((-not $Post.attachments -or $Post.attachments.Count -eq 0) -and $Post.copy_history -and $Post.copy_history.Count -gt 0) { return $false }
    if ($CleanedText -match $GalPosterRegex) { return $false }
    if ($Width -gt 0 -and $Height -gt 0 -and $Width -lt ($Height * 1.1)) { return $false }
    return $true
}

function Get-VkNumericPostId($Item) {
    if ($Item.id -and ("$($Item.id)" -match '(\d+)$')) { return [int]$Matches[1] }
    if ($Item.sourceUrl -and ("$($Item.sourceUrl)" -match 'wall-\d+_(\d+)')) { return [int]$Matches[1] }
    return 0
}

function Build-VkGalleryItems($Posts, [System.Collections.Generic.HashSet[string]]$ExistingGalleryKeys, [int]$MinPostId = 0) {
    $results = @()
    $seenUrls = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($post in @($Posts)) {
        if ($post.marked_as_ads -eq 1 -or -not $post.id) { continue }
        if ($MinPostId -gt 0 -and ([int]$post.id) -le $MinPostId) { continue }
        $sourceUrl = "https://vk.com/wall${VkOwnerId}_$($post.id)"
        $key = Get-CanonicalKey $sourceUrl
        if ($ExistingGalleryKeys.Contains($key) -or $seenUrls.Contains($key)) { continue }

        $rawText = ($post.text + '').Trim()
        $atts = $post.attachments
        if ((-not $atts -or $atts.Count -eq 0) -and $post.copy_history -and $post.copy_history.Count -gt 0) {
            $atts = $post.copy_history[0].attachments
            if (-not $rawText) { $rawText = ($post.copy_history[0].text + '').Trim() }
        }

        $photoInfo = Get-VkGalleryPhotoInfo $atts $NewsMaxWidth
        $cleaned = Clean-VkText $rawText
        if (-not $photoInfo.Url -or -not (Test-LiveGalleryPost $post $cleaned $photoInfo.Count $photoInfo.Width $photoInfo.Height)) { continue }

        $null = $seenUrls.Add($key)
        $firstLine = if ($cleaned) { ($cleaned -split "`n")[0] } else { '' }
        $headLine = [regex]::Replace($firstLine, '^[^\p{L}\p{N}«"]+', '').Trim()
        $title = if ($headLine) { Truncate-Words $headLine 95 } else { 'Фотохроника МОСГ' }
        $epoch = [datetimeoffset]::FromUnixTimeSeconds([int64]$post.date).ToOffset([timespan]::FromHours(9)).DateTime

        $results += [pscustomobject]@{
            id             = "gal-vk-$($post.id)"
            isoDate        = $epoch.ToString('yyyy-MM-dd')
            date           = Format-RuDate $epoch
            category       = Get-GalleryCategory ($cleaned + ' ' + $title)
            title          = $title
            sourceLabel    = 'ВКонтакте · МОСГ'
            sourceUrl      = $sourceUrl
            src            = $photoInfo.Url
            fallbackSrc    = $photoInfo.Url
            objectPosition = '50% 28%'
            alt            = $title
        }
    }

    Write-Host "[VK] Получено новых фото для фотоленты: $($results.Count)"
    return ,$results
}

function Get-VkItems([System.Collections.Generic.HashSet[string]]$ExistingKeys) {
    $posts = Get-VkWallPosts 15
    return ,(Build-VkNewsItems $posts $ExistingKeys)
}

function Get-ZabguItems([System.Collections.Generic.HashSet[string]]$ExistingKeys) {
    $results = @()
    $seenBatch = New-Object 'System.Collections.Generic.HashSet[string]'
    $sha1 = [System.Security.Cryptography.SHA1]::Create()
    $nowChitaDate = [datetimeoffset]::UtcNow.ToOffset([timespan]::FromHours(9)).Date
    $detailProbes = 0

    try {
        for ($page = 1; $page -le 3; $page++) {
            $listUrl = "$ZabguBase/php/news.php?category=1&news_page=$page"
            try {
                $pageHtml = Invoke-Utf8Get $listUrl
            } catch {
                Write-Warning "[ZabGU] Не удалось загрузить страницу ${page}: $($_.Exception.Message)"
                continue
            }

            $blocks = [regex]::Split($pageHtml, '<div\s+class=["'']preview_new(?:_end)?["'']>')
            for ($i = 1; $i -lt $blocks.Count; $i++) {
                $chunk = $blocks[$i]
                if ($chunk.Length -gt 3500) { $chunk = $chunk.Substring(0, 3500) }

                if ($chunk -notmatch 'href=["'']([^"'']*open_news\.php\?[^"'']+)["'']') { continue }
                $fullUrl = Resolve-ZabguUrl $Matches[1]
                $key = Get-CanonicalKey $fullUrl
                if ($ExistingKeys.Contains($key) -or $seenBatch.Contains($key)) { continue }

                if ($chunk -notmatch '(?is)<div\s+class=["'']headline["'']>(.*?)</div>') { continue }
                $rawTitle = Strip-Html $Matches[1]

                if ($chunk -notmatch '(?is)<p\s+class=["'']day["'']>\s*(\d{1,2})\s*([А-ЯЁ]{3})\s*</p>') { continue }
                $dayNum = [int]$Matches[1]
                $monAbbr = $Matches[2].ToUpperInvariant()
                if (-not $ZabguMonths.ContainsKey($monAbbr)) { continue }
                $monNum = $ZabguMonths[$monAbbr]

                if ($chunk -notmatch '<p\s+class=["'']yearInTileNewsOnPageWithAllNews["'']>\s*(\d{4})\s*</p>') { continue }
                $yearNum = [int]$Matches[1]

                $null = $seenBatch.Add($key)
                $postDt = Get-Date -Year $yearNum -Month $monNum -Day $dayNum
                $isFresh = ($nowChitaDate - $postDt.Date).TotalDays -le $ZabguFreshDays
                $titleMatch = ("$rawTitle $key" -match $MiningRegex)

                if ($titleMatch) {
                    $detail = Get-ZabguDetail $fullUrl $rawTitle
                } elseif ($page -le 2 -and $isFresh -and $detailProbes -lt $MaxZabguDetailProbes) {
                    $detailProbes++
                    $detail = Get-ZabguDetail $fullUrl $rawTitle
                    if ("$($detail.Title) $($detail.Summary) $($detail.Details)" -notmatch $MiningRegex) { continue }
                } else {
                    continue
                }

                $imgUrl = 'assets/img/corpus-hall-ga.jpg'
                if ($chunk -match '<img[^>]+src=["'']([^"'']+)["''][^>]*class=["'']img_news["'']' -or $chunk -match '<img[^>]+class=["'']img_news["''][^>]*src=["'']([^"'']+)["'']') {
                    $imgUrl = Resolve-ZabguUrl $Matches[1]
                }

                $hashBytes = $sha1.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($key))
                $hashHex = ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToLowerInvariant().Substring(0, 8)
                $itemId = "zabgu-$($postDt.ToString('yyyyMMdd'))-$hashHex"

                $results += [pscustomobject]@{
                    id          = $itemId
                    isoDate     = $postDt.ToString('yyyy-MM-dd')
                    date        = Format-RuDate $postDt
                    category    = Get-Category "$($detail.Title) $($detail.Summary)"
                    title       = $detail.Title
                    summary     = $detail.Summary
                    details     = $detail.Details
                    image       = [pscustomobject]@{
                        src         = $imgUrl
                        fallbackSrc = $imgUrl
                        alt         = $detail.Title
                    }
                    sourceLabel = 'ЗабГУ (zabgu.ru)'
                    sourceUrl   = $fullUrl
                }
            }
        }
    } finally {
        $sha1.Dispose()
    }

    Write-Host "[ZabGU] Найдено новых новостей по горному профилю: $($results.Count)"
    return ,$results
}

function Compress-ImageBytes([byte[]]$RawBytes, [int]$MaxWidth = 960, [int]$Quality = 78) {
    if (-not $RawBytes -or $RawBytes.Length -lt 1000) {
        return @{ Bytes = $RawBytes; Ext = '' }
    }
    Add-Type -AssemblyName System.Drawing
    $ms = New-Object System.IO.MemoryStream(,$RawBytes)
    $outMs = New-Object System.IO.MemoryStream
    $img = $null
    $bmp = $null
    $g = $null
    $encParams = $null
    try {
        $img = [System.Drawing.Image]::FromStream($ms)
        $w = $img.Width
        $h = $img.Height
        $wasResized = $false
        if ($MaxWidth -gt 0 -and $w -gt $MaxWidth) {
            $h = [int][math]::Max(1, [math]::Round($h * ($MaxWidth / [double]$w)))
            $w = $MaxWidth
            $wasResized = $true
        }
        $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.Clear([System.Drawing.Color]::White)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.DrawImage($img, 0, 0, $w, $h)
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
        $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
        $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [int64]$Quality)
        $bmp.Save($outMs, $codec, $encParams)
        $outBytes = $outMs.ToArray()
        if ($outBytes.Length -ge 1000 -and ($outBytes.Length -lt $RawBytes.Length -or $wasResized)) {
            return @{ Bytes = $outBytes; Ext = '.jpg' }
        }
    } catch {
        Write-Warning "[IMG] Предупреждение сжатия System.Drawing: $($_.Exception.Message)"
    } finally {
        if ($encParams) { $encParams.Dispose() }
        if ($g) { $g.Dispose() }
        if ($bmp) { $bmp.Dispose() }
        if ($img) { $img.Dispose() }
        if ($outMs) { $outMs.Dispose() }
        if ($ms) { $ms.Dispose() }
    }
    return @{ Bytes = $RawBytes; Ext = '' }
}

function Save-CompressedRemoteImage($ImgObj, [string]$TargetDir, [string]$RelPrefix, [string]$ItemId, [int]$MaxWidth) {
    $src = ($ImgObj.src + '').Trim()
    if (-not ($src.StartsWith('http://') -or $src.StartsWith('https://'))) { return $false }

    $ext = '.jpg'
    $uriPath = ([Uri]$src).AbsolutePath.ToLowerInvariant()
    if ($uriPath.EndsWith('.png')) { $ext = '.png' }
    elseif ($uriPath.EndsWith('.webp')) { $ext = '.webp' }

    if (-not (Test-Path $TargetDir)) { New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null }
    try {
        $bytes = Invoke-BytesGet $src
        if ($bytes.Length -lt 1000) { return $false }
        $compressed = Compress-ImageBytes $bytes $MaxWidth $JpegQuality
        if ($compressed.Ext) { $ext = $compressed.Ext }
        $fileName = "$ItemId$ext"
        $target = Join-Path $TargetDir $fileName
        foreach ($oldExt in $ImageExts) {
            $oldVariant = Join-Path $TargetDir "$ItemId$oldExt"
            if ($oldVariant -ne $target -and (Test-Path $oldVariant)) {
                Remove-Item -LiteralPath $oldVariant -Force
            }
        }
        [System.IO.File]::WriteAllBytes($target, $compressed.Bytes)
        $ImgObj.fallbackSrc = $src
        $ImgObj.src = "$RelPrefix/$fileName"
        return $true
    } catch {
        Write-Warning "[IMG] Не удалось скачать фото для ${ItemId}: $($_.Exception.Message)"
        return $false
    }
}

function Cache-ItemImage($Item) {
    return (Save-CompressedRemoteImage $Item.image $ImgDir 'assets/img/news' $Item.id $NewsMaxWidth)
}

function Cache-GalleryImage($Item) {
    return (Save-CompressedRemoteImage $Item $GalleryDir 'assets/img/gallery' $Item.id $GalleryMaxWidth)
}

function Remove-StaleImages([string]$DirPath, [string]$RelPrefix, [System.Collections.Generic.HashSet[string]]$ActivePaths) {
    if (-not (Test-Path $DirPath)) { return 0 }
    $leaf = Split-Path -Leaf $DirPath
    if ($leaf -notin @('news', 'gallery')) { return 0 }
    $removed = 0
    foreach ($f in (Get-ChildItem -LiteralPath $DirPath -File)) {
        if ($f.Extension.ToLowerInvariant() -notin $ImageExts) { continue }
        $rel = "$RelPrefix/$($f.Name)"
        if (-not $ActivePaths.Contains($rel)) {
            Remove-Item -LiteralPath $f.FullName -Force
            $removed++
        }
    }
    return $removed
}

$feed = Load-Feed
$existingItems = @($feed.items)
$existingGallery = @($feed.gallery)
$existingKeys = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($it in $existingItems) {
    if ($it.sourceUrl) { $null = $existingKeys.Add((Get-CanonicalKey $it.sourceUrl)) }
}
$existingGalKeys = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($g in $existingGallery) {
    if ($g.sourceUrl) { $null = $existingGalKeys.Add((Get-CanonicalKey $g.sourceUrl)) }
}

$minGalleryPostId = 0
if ($existingGallery.Count -ge $MaxGalleryItems) {
    foreach ($g in $existingGallery) {
        $gid = Get-VkNumericPostId $g
        if ($gid -gt $minGalleryPostId) { $minGalleryPostId = $gid }
    }
}

$vkPosts = @(Get-VkWallPosts 25)
$newItems = @(
    @(Build-VkNewsItems $vkPosts $existingKeys) + @(Get-ZabguItems $existingKeys) |
    Where-Object { $_ -is [pscustomobject] -and $_.id }
)
$newGallery = @(
    @(Build-VkGalleryItems $vkPosts $existingGalKeys $minGalleryPostId) |
    Where-Object { $_ -is [pscustomobject] -and $_.id }
)

$mergedItems = @($newItems + $existingItems) | Sort-Object -Property @{ Expression = { $_.isoDate }; Descending = $true }, @{ Expression = { $_.id }; Descending = $true } | Select-Object -First $MaxItems
$mergedGallery = @($newGallery + $existingGallery) | Sort-Object -Property @{ Expression = { $_.isoDate }; Descending = $true }, @{ Expression = { $_.id }; Descending = $true } | Select-Object -First $MaxGalleryItems

$cachedCount = 0
if ($DownloadImages) {
    foreach ($it in $mergedItems) {
        if (Cache-ItemImage $it) { $cachedCount++ }
    }
    foreach ($g in $mergedGallery) {
        if (Cache-GalleryImage $g) { $cachedCount++ }
    }
}

$prunedCount = 0
if ($mergedItems.Count -gt 0) {
    $activeNews = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($it in $mergedItems) {
        if ($it.image -and $it.image.src) { $null = $activeNews.Add(($it.image.src -replace '\\', '/')) }
    }
    $prunedCount += Remove-StaleImages $ImgDir 'assets/img/news' $activeNews
}
if ($mergedGallery.Count -gt 0) {
    $activeGal = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($g in $mergedGallery) {
        if ($g.src) { $null = $activeGal.Add(($g.src -replace '\\', '/')) }
    }
    $prunedCount += Remove-StaleImages $GalleryDir 'assets/img/gallery' $activeGal
}

if ($newItems.Count -eq 0 -and $newGallery.Count -eq 0 -and $cachedCount -eq 0 -and $prunedCount -eq 0 -and -not $Touch) {
    Write-Output '[Sync] Новых записей и фото не найдено — data/news-feed.js актуален.'
    exit 0
}

$nowChita = [datetimeoffset]::UtcNow.ToOffset([timespan]::FromHours(9))

$outFeed = [pscustomobject]@{
    updatedAt    = $nowChita.ToString('yyyy-MM-ddTHH:mm:sszzz')
    updatedLabel = Format-RuDate $nowChita.DateTime
    sources      = @('vk.com/mosg_mining', 'zabgu.ru')
    items        = @($mergedItems)
    gallery      = @($mergedGallery)
}

Save-Feed $outFeed
Write-Output "[Sync] Обновлён data/news-feed.js: новостей=$($mergedItems.Count) (+$($newItems.Count)), фотолента=$($mergedGallery.Count) (+$($newGallery.Count)), скачано=$cachedCount, удалено старых=$prunedCount"
