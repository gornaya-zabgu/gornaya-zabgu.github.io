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
$FeedPrefix = 'window.GA_NEWS_FEED = '
$MaxItems = 15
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

$MiningRegex = '(?i)(горн(?:ая|ой|ую|ый|ого|ое|ых|ым|ом|як|оруд|одоб)|мосг|недропольз|рудник|карьер|маркшейд|обогащен|геолог|удокан|быстрин|ппгхо|росатом\s*недр|хиагд|мангазе|case-in|металлы\s+будущ|минеральн(?:ое|ого)\s+сырь|авдеев|шумилов)'
$CareerRegex = '(?i)(ваканс|карьер|практик|стажировк|трудоустр|работодател|день\s+карьер|набор)'
$PartnerRegex = '(?i)(быстрин|удокан|росатом|ппгхо|хиагд|мангазе|алрос|суэк|ареал|highland|micromine|полюс|соглашен|базов(?:ая|ую)\s+кафедр|партн[её]р)'
$ScienceRegex = '(?i)(наук|конференц|case-in|кейс|рнф|грант|исследован|металлы\s+будущ|лаборатор|ноц|компас|форум|приоритет)'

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
        }
    }
    $raw = [System.IO.File]::ReadAllText($FeedPath, [System.Text.Encoding]::UTF8).Trim()
    if ($raw.StartsWith($FeedPrefix)) { $raw = $raw.Substring($FeedPrefix.Length).Trim() }
    if ($raw.EndsWith(';')) { $raw = $raw.Substring(0, $raw.Length - 1).Trim() }
    return ($raw | ConvertFrom-Json)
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
        if ($txt -match '(©|ЗабГУ|Версия для слабовидящих|Поделиться|Все новости|Приёмная комиссия)') { continue }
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

function Get-VkItems([System.Collections.Generic.HashSet[string]]$ExistingKeys) {
    $token = ($env:VK_SERVICE_TOKEN + '').Trim()
    if (-not $token) {
        Write-Host '[VK] Токен VK_SERVICE_TOKEN не задан — пропуск синхронизации ВКонтакте.'
        return @()
    }

    $url = "https://api.vk.com/method/wall.get?domain=$VkDomain&count=15&v=5.199&access_token=$([uri]::EscapeDataString($token))"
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

    $results = @()
    foreach ($post in $payload.response.items) {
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

        $photoUrl = $null
        if ($atts) {
            foreach ($att in $atts) {
                if ($att.type -eq 'photo' -and $att.photo.sizes) {
                    $pref = $att.photo.sizes | Where-Object { $_.width -le 1280 } | Sort-Object width -Descending | Select-Object -First 1
                    if (-not $pref) { $pref = $att.photo.sizes | Sort-Object width -Descending | Select-Object -First 1 }
                    if ($pref.url) { $photoUrl = $pref.url; break }
                }
            }
        }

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

function Get-ZabguItems([System.Collections.Generic.HashSet[string]]$ExistingKeys) {
    $results = @()
    $seenBatch = New-Object 'System.Collections.Generic.HashSet[string]'
    $sha1 = [System.Security.Cryptography.SHA1]::Create()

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
                if ("$rawTitle $key" -notmatch $MiningRegex) { continue }

                if ($chunk -notmatch '(?is)<p\s+class=["'']day["'']>\s*(\d{1,2})\s*([А-ЯЁ]{3})\s*</p>') { continue }
                $dayNum = [int]$Matches[1]
                $monAbbr = $Matches[2].ToUpperInvariant()
                if (-not $ZabguMonths.ContainsKey($monAbbr)) { continue }
                $monNum = $ZabguMonths[$monAbbr]

                if ($chunk -notmatch '<p\s+class=["'']yearInTileNewsOnPageWithAllNews["'']>\s*(\d{4})\s*</p>') { continue }
                $yearNum = [int]$Matches[1]

                $null = $seenBatch.Add($key)
                $postDt = Get-Date -Year $yearNum -Month $monNum -Day $dayNum

                $imgUrl = 'assets/img/corpus-hall-ga.jpg'
                if ($chunk -match '<img[^>]+src=["'']([^"'']+)["''][^>]*class=["'']img_news["'']' -or $chunk -match '<img[^>]+class=["'']img_news["''][^>]*src=["'']([^"'']+)["'']') {
                    $imgUrl = Resolve-ZabguUrl $Matches[1]
                }

                $detail = Get-ZabguDetail $fullUrl $rawTitle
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

function Cache-ItemImage($Item) {
    $src = ($Item.image.src + '').Trim()
    if (-not ($src.StartsWith('http://') -or $src.StartsWith('https://'))) { return $false }

    $ext = '.jpg'
    $uriPath = ([Uri]$src).AbsolutePath.ToLowerInvariant()
    if ($uriPath.EndsWith('.png')) { $ext = '.png' }
    elseif ($uriPath.EndsWith('.webp')) { $ext = '.webp' }

    if (-not (Test-Path $ImgDir)) { New-Item -ItemType Directory -Path $ImgDir -Force | Out-Null }
    $fileName = "$($Item.id)$ext"
    $target = Join-Path $ImgDir $fileName
    try {
        $bytes = Invoke-BytesGet $src
        if ($bytes.Length -lt 1000) { return $false }
        [System.IO.File]::WriteAllBytes($target, $bytes)
        $Item.image.fallbackSrc = $src
        $Item.image.src = "assets/img/news/$fileName"
        return $true
    } catch {
        Write-Warning "[IMG] Не удалось скачать фото для $($Item.id): $($_.Exception.Message)"
        return $false
    }
}

$feed = Load-Feed
$existingItems = @($feed.items)
$existingKeys = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($it in $existingItems) {
    if ($it.sourceUrl) { $null = $existingKeys.Add((Get-CanonicalKey $it.sourceUrl)) }
}

$newItems = @(
    @(Get-VkItems $existingKeys) + @(Get-ZabguItems $existingKeys) |
    Where-Object { $_ -is [pscustomobject] -and $_.id }
)

$cachedCount = 0
if ($DownloadImages) {
    foreach ($it in ($newItems + $existingItems)) {
        if (Cache-ItemImage $it) { $cachedCount++ }
    }
}

if ($newItems.Count -eq 0 -and $cachedCount -eq 0 -and -not $Touch) {
    Write-Output '[Sync] Новых записей не найдено — data/news-feed.js актуален.'
    exit 0
}

$merged = @($newItems + $existingItems) | Sort-Object -Property @{ Expression = { $_.isoDate }; Descending = $true }, @{ Expression = { $_.id }; Descending = $true } | Select-Object -First $MaxItems
$nowChita = [datetimeoffset]::UtcNow.ToOffset([timespan]::FromHours(9))

$outFeed = [pscustomobject]@{
    updatedAt    = $nowChita.ToString('yyyy-MM-ddTHH:mm:sszzz')
    updatedLabel = Format-RuDate $nowChita.DateTime
    sources      = @('vk.com/mosg_mining', 'zabgu.ru')
    items        = @($merged)
}

Save-Feed $outFeed
Write-Output "[Sync] Обновлён data/news-feed.js: всего=$($merged.Count), новых=$($newItems.Count), скачано фото=$cachedCount"
