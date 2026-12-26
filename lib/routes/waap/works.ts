import { load } from 'cheerio';
import type { Context } from 'hono';
import iconv from 'iconv-lite';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.waap.co.jp';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

function encodeShiftJisQuery(value: string): string {
    const buf = iconv.encode(value, 'shift_jis');
    let out = '';
    for (const byte of buf) {
        if ((byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) || byte === 0x2d || byte === 0x2e || byte === 0x5f || byte === 0x7e) {
            out += String.fromCharCode(byte);
        } else {
            out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
        }
    }
    return out;
}

async function fetchShiftJisHtml(url: string): Promise<string> {
    const buffer = await ofetch(url, { method: 'POST', responseType: 'arrayBuffer' });
    return iconv.decode(Buffer.from(buffer), 'shift_jis');
}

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

const SKIP_LABELS = new Set(['定価', '配信価格', 'メーカー', 'ブランド', '種類', '品番']);

async function fetchWorkDetail(link: string, itemCode: string): Promise<DataItem> {
    const cached = await cache.tryGet(`waap:work:${itemCode}`, async () => {
        const html = await fetchShiftJisHtml(link);
        const $ = load(html);

        const title = $('h3').first().text().replaceAll(/\s+/g, ' ').trim() || $('title').text().split(' - ')[0]?.trim() || itemCode;

        const infoRows: Array<{ label: string; value: string }> = [];
        const authors: Array<{ name: string; url?: string }> = [];
        const categories: string[] = [];
        let pubDate: Date | undefined;

        $('ul.title_shosai li').each((_, liEl) => {
            const $li = $(liEl);
            const fullText = $li.text().replaceAll('\u00A0', ' ').replaceAll(/\s+/g, ' ').trim();
            const sepIdx = fullText.search(/[：:]/);
            if (sepIdx <= 0) {
                return;
            }
            const label = fullText.slice(0, sepIdx).trim();
            const rawValue = fullText.slice(sepIdx + 1).trim();
            if (!label || !rawValue || rawValue === '---' || SKIP_LABELS.has(label)) {
                return;
            }

            const links = $li
                .find('a')
                .toArray()
                .map((aEl) => {
                    const $a = $(aEl);
                    const text = $a.text().trim();
                    const href = $a.attr('href')?.trim();
                    return {
                        text,
                        url: href ? new URL(href, `${SITE_URL}/work/`).href : undefined,
                    };
                })
                .filter((entry) => Boolean(entry.text));

            if (label === '発売日' || label === '発売月') {
                const parsed = parseDate(rawValue, 'YYYY年MM月DD日') ?? parseDate(rawValue, 'YYYY年M月D日') ?? parseDate(rawValue, 'YYYY年MM月') ?? parseDate(rawValue);
                if (parsed) {
                    pubDate = timezone(parsed, +9);
                }
                infoRows.push({ label, value: rawValue });
                return;
            }

            if (label === '出演者') {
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
                } else {
                    infoRows.push({ label, value: rawValue });
                }
                return;
            }

            if (label === 'ジャンル') {
                const seen = new Set<string>();
                for (const entry of links) {
                    if (seen.has(entry.text)) {
                        continue;
                    }
                    seen.add(entry.text);
                    categories.push(entry.text);
                }
                return;
            }

            if (links.length > 0) {
                const parts = links.map((entry) => (entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text));
                infoRows.push({ label, value: parts.join(' ') });
                return;
            }

            infoRows.push({ label, value: rawValue });
        });

        const coverHref = $('li.title_img a').first().attr('href')?.trim() || $('li.title_img img').first().attr('src')?.trim();
        const coverUrl = coverHref ? new URL(coverHref, `${SITE_URL}/work/`).href : undefined;

        const sampleImages = [
            ...new Set(
                $('a[href*="SampleBImg"]')
                    .toArray()
                    .map((el) => $(el).attr('href')?.trim())
                    .filter((href): href is string => Boolean(href && !href.includes('no_image')))
                    .map((href) => new URL(href, `${SITE_URL}/work/`).href)
            ),
        ].filter((url) => url !== coverUrl);

        const descriptionParts: string[] = [];
        const infoHtml = renderInfoTable(infoRows);
        if (infoHtml) {
            descriptionParts.push(infoHtml);
        }
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (sampleImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(sampleImages));
        }

        const item: DataItem = {
            title,
            link,
            guid: `waap:work:${itemCode}`,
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
        throw new Error(`Failed to fetch WAAP work: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/works/:serch?/:tlname?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/waap/works/10/ドリームチケット',
    parameters: {
        serch: 'Search type ID from WAAP URL (`serch` param), e.g. `10` (maker), `9` (brand), `2` (actress), `3` (genre), `5` (month)',
        tlname: 'UTF-8 filter name (`tlname` param), e.g. `ドリームチケット`',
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
            source: ['www.waap.co.jp/', 'www.waap.co.jp/top.php', 'www.waap.co.jp/work/search.php'],
            target: '/works',
        },
    ],
    name: 'Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const serch = ctx.req.param('serch')?.trim();
        const tlname = ctx.req.param('tlname')?.trim();
        const limit = getRouteLimit(ctx, 15);

        const listUrl =
            serch && tlname
                ? `${SITE_URL}/work/search.php?serch=${encodeURIComponent(serch)}&onrls=new&tlname=${encodeShiftJisQuery(tlname)}&pg=1`
                : `${SITE_URL}/work/search.php?key01=${encodeShiftJisQuery('アダルト')}&key02=&onrls=new&limit=15&pg=1`;

        const html = await fetchShiftJisHtml(listUrl);
        const $ = load(html);

        const seen = new Set<string>();
        const works: Array<{ itemCode: string; url: string }> = [];

        $('a[href*="item.php?itemcode="]').each((_, el) => {
            if (works.length >= limit) {
                return;
            }
            const href = $(el).attr('href')?.trim();
            if (!href) {
                return;
            }
            const match = /itemcode=([^&#]+)/i.exec(href);
            if (!match) {
                return;
            }
            const itemCode = match[1];
            if (seen.has(itemCode)) {
                return;
            }
            seen.add(itemCode);
            works.push({
                itemCode,
                url: `${SITE_URL}/work/item.php?itemcode=${encodeURIComponent(itemCode)}`,
            });
        });

        const items = await pMap(works, (work) => fetchWorkDetail(work.url, work.itemCode), { concurrency: 5 });

        return {
            title: tlname ? `WAAP - ${tlname}` : 'WAAP - 新作作品',
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
