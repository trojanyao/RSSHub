import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.alicejapan.co.jp';
const REQUEST_HEADERS = {
    Cookie: 'ageverification=t',
};

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

function renderInfoTable(rows: Array<{ label: string; value: string }>): string {
    if (rows.length === 0) {
        return '';
    }
    const body = rows
        .map((row) => `<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">${row.label}</td><td>&nbsp;&nbsp;&nbsp;</td><td>${row.value}</td></tr>`)
        .join('');
    return `<table><tbody>${body}</tbody></table>`;
}

function renderTwoColumnGrid(urls: string[]): string {
    const columns = 2;
    const rows: string[] = [];
    for (let i = 0; i < urls.length; i += columns) {
        const cells = urls
            .slice(i, i + columns)
            .map((imgUrl) => `<td align="center" valign="middle" style="text-align:center;vertical-align:middle;"><img src="${imgUrl}" /></td>`)
            .join('');
        rows.push(`<tr>${cells}</tr>`);
    }
    return `<table><tbody>${rows.join('')}</tbody></table>`;
}

function extractPreviewImages(html: string, itemId: string): string[] {
    if (!itemId) {
        return [];
    }
    const regex = new RegExp(`https?://www\\.alicejapan\\.co\\.jp/images/item/${itemId}_preview_(\\d+)\\.jpg`, 'gi');
    const byIndex = new Map<number, string>();

    for (const match of html.matchAll(regex)) {
        const index = Number(match[1] ?? -1);
        if (index >= 0 && !byIndex.has(index)) {
            byIndex.set(index, match[0]);
        }
    }

    return [...byIndex].toSorted((a, b) => a[0] - b[0]).map(([, url]) => url);
}

async function fetchWorkDetail(link: string, itemId: string): Promise<DataItem> {
    const cached = await cache.tryGet(`alicejapan:work:${itemId}`, async () => {
        const html = await ofetch<string>(link, { headers: REQUEST_HEADERS });
        const $ = load(html);

        const title =
            $('h1')
                .toArray()
                .map((el) => $(el))
                .find(($el) => !$el.hasClass('sp-logo') && Boolean($el.text().trim()))
                ?.text()
                .replaceAll(/\s+/g, ' ')
                .trim() || link;

        const infoRows: Array<{ label: string; value: string }> = [];
        const authors: Array<{ name: string; url?: string }> = [];
        const categories: string[] = [];
        let pubDate: Date | undefined;

        const $infoTable = $('table')
            .toArray()
            .map((el) => $(el))
            .find(($tbl) => {
                const txt = $tbl.text();
                return txt.includes('品番') && txt.includes('発売日');
            });

        $infoTable?.find('tr').each((_, trEl) => {
            const label = $(trEl).find('th').first().text().trim();
            const $td = $(trEl).find('td').first();
            if (!label || $td.length === 0) {
                return;
            }

            const links = $td
                .find('a')
                .toArray()
                .map((aEl) => {
                    const $a = $(aEl);
                    const text = $a.text().trim();
                    const href = $a.attr('href')?.trim();
                    return {
                        text,
                        url: href ? new URL(href, `${SITE_URL}/`).href : undefined,
                    };
                })
                .filter((entry) => Boolean(entry.text));

            if (label === '発売日') {
                const dateText = $td.text().replaceAll(/\s+/g, ' ').trim();
                if (dateText) {
                    const parsed = parseDate(dateText, 'YYYY年MM月DD日') ?? parseDate(dateText, 'YYYY年M月D日') ?? parseDate(dateText);
                    if (parsed) {
                        pubDate = timezone(parsed, +9);
                    }
                    infoRows.push({ label, value: dateText });
                }
                return;
            }

            if (label === '女優名') {
                const seen = new Set<string>();
                const parts: string[] = [];
                for (const entry of links) {
                    if (seen.has(entry.text)) {
                        continue;
                    }
                    seen.add(entry.text);
                    authors.push({ name: entry.text, url: entry.url });
                    parts.push(entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text);
                }
                if (parts.length > 0) {
                    infoRows.push({ label, value: parts.join(' ') });
                }
                return;
            }

            if (label === 'ジャンル') {
                const seen = new Set<string>();
                const parts: string[] = [];
                for (const entry of links) {
                    if (seen.has(entry.text)) {
                        continue;
                    }
                    seen.add(entry.text);
                    categories.push(entry.text);
                    parts.push(entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text);
                }
                if (parts.length > 0) {
                    infoRows.push({ label, value: parts.join(' ') });
                }
                return;
            }

            if (links.length > 0) {
                const parts = links.map((entry) => (entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text));
                infoRows.push({ label, value: parts.join(' ') });
                return;
            }

            const plainText = $td.text().replaceAll(/\s+/g, ' ').trim();
            if (plainText) {
                infoRows.push({ label, value: plainText });
            }
        });

        const coverHref = $('a.zoom').first().attr('href')?.trim();
        const coverUrl = coverHref ? new URL(coverHref, `${SITE_URL}/`).href : undefined;
        const previewImages = extractPreviewImages(html, itemId).filter((url) => url !== coverUrl);

        const descriptionParts: string[] = [];
        const infoHtml = renderInfoTable(infoRows);
        if (infoHtml) {
            descriptionParts.push(infoHtml);
        }
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (previewImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(previewImages));
        }

        const item: DataItem = {
            title,
            link,
            guid: `alicejapan:work:${itemId}`,
            description: descriptionParts.join(''),
        };

        if (pubDate) {
            item.pubDate = pubDate;
        }
        if (authors.length > 0) {
            item.author = authors;
        }
        if (categories.length > 0) {
            item.category = categories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch Alice Japan work: ${link}`);
    }

    return cached;
}

function buildListTarget(type: string): { url: string; title: string } {
    switch (type) {
        case 'reserve':
            return {
                url: `${SITE_URL}/search_item.php?date_word=new_reserve`,
                title: 'アリスJAPAN - 通販予約商品',
            };
        case 'dvd':
            return {
                url: `${SITE_URL}/search_item.php?date_word=new_release&filter_have_dvd`,
                title: 'アリスJAPAN - 通販新着商品',
            };
        case 'all':
            return {
                url: `${SITE_URL}/search_item.php?date_word=new_release`,
                title: 'アリスJAPAN - 新着商品',
            };
        case 'release':
            return {
                url: `${SITE_URL}/search_item.php?date_word=new_release&filter_have_vod=t`,
                title: 'アリスJAPAN - 新作動画',
            };
        default:
            return {
                url: `${SITE_URL}/search_item.php?date_word=${encodeURIComponent(type)}`,
                title: `アリスJAPAN - ${type}`,
            };
    }
}

export const route: Route = {
    path: ['/works/:type?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/alicejapan/works',
    parameters: {
        type: 'List type: `release` (default, VOD releases), `reserve` (pre-orders), `dvd`, `all`, or `YYYYMM` (e.g. `202701`)',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        supportRadar: true,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.alicejapan.co.jp/', 'www.alicejapan.co.jp/top.php', 'www.alicejapan.co.jp/search_item.php'],
            target: '/works',
        },
    ],
    name: 'Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const type = ctx.req.param('type') || 'release';
        const limit = getRouteLimit(ctx, 20);

        const target = buildListTarget(type);
        const html = await ofetch<string>(target.url, { headers: REQUEST_HEADERS });
        const $ = load(html);

        const seen = new Set<string>();
        const works: Array<{ itemId: string; url: string }> = [];

        $('a[href*="item.php?item_id="]').each((_, el) => {
            if (works.length >= limit) {
                return;
            }
            const href = $(el).attr('href')?.trim();
            if (!href || href.includes('search_item.php')) {
                return;
            }
            const idMatch = /item_id=([a-f0-9]+)/i.exec(href);
            if (!idMatch) {
                return;
            }
            const itemId = idMatch[1];
            if (seen.has(itemId)) {
                return;
            }
            seen.add(itemId);
            works.push({
                itemId,
                url: `${SITE_URL}/item.php?item_id=${itemId}`,
            });
        });

        const items = await pMap(works, (work) => fetchWorkDetail(work.url, work.itemId), { concurrency: 5 });

        return {
            title: target.title,
            link: target.url,
            language: 'ja',
            item: items,
        };
    },
};
