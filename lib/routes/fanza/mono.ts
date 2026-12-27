import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

import { normalizeStudioName } from './utils';

const SITE_URL = 'https://www.dmm.co.jp';
const REQUEST_HEADERS = {
    Cookie: 'age_check_done=1',
};
const VALID_FILTERS = new Set(['maker', 'label', 'series', 'actress', 'genre', 'director']);
const SKIP_LABELS = new Set(['ジャンル', 'レーベル', '監督', '関連タグ', '平均評価', 'お気に入り登録数']);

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

function upgradeSampleUrl(url: string): string {
    if (/jp-\d+\.jpg$/i.test(url)) {
        return url;
    }
    return url.replace(/-(\d+)\.jpg$/i, 'jp-$1.jpg');
}

async function fetchMonoDetail(cid: string, fallbackTitle: string): Promise<DataItem> {
    const link = `${SITE_URL}/mono/dvd/-/detail/=/cid=${cid}/`;
    const cached = await cache.tryGet(`fanza:mono:dvd:v2:${cid}`, async () => {
        const html = await ofetch<string>(link, { headers: REQUEST_HEADERS });
        const $ = load(html);

        const title = $('#title').first().text().replaceAll(/\s+/g, ' ').trim() || fallbackTitle || cid;

        const infoRows: Array<{ label: string; value: string }> = [];
        const authors: Array<{ name: string; url?: string }> = [];
        const categories: string[] = [];
        let pubDate: Date | undefined;

        $('table.mg-b20 tr').each((_, trEl) => {
            const $tds = $(trEl).find('td');
            if ($tds.length < 2) {
                return;
            }
            const label = $tds.eq(0).text().replace(/[：:]\s*$/, '').trim();
            const $valTd = $tds.eq(1);
            const rawValue = $valTd.text().replaceAll(/\s+/g, ' ').trim();
            if (!label || !rawValue || rawValue === '----') {
                return;
            }

            const links = $valTd
                .find('a')
                .toArray()
                .map((aEl) => {
                    const $a = $(aEl);
                    const text = $a.text().trim();
                    const href = $a.attr('href')?.trim();
                    return {
                        text,
                        url: href && !href.startsWith('javascript:') ? new URL(href, SITE_URL).href : undefined,
                    };
                })
                .filter((entry) => Boolean(entry.text));

            if (label === 'ジャンル') {
                const seen = new Set<string>();
                for (const entry of links) {
                    if (!seen.has(entry.text)) {
                        seen.add(entry.text);
                        categories.push(entry.text);
                    }
                }
                return;
            }

            if (SKIP_LABELS.has(label)) {
                return;
            }

            if (label === '発売日') {
                const parsed = parseDate(rawValue, 'YYYY/MM/DD') ?? parseDate(rawValue);
                if (parsed) {
                    pubDate = timezone(parsed, +9);
                }
                infoRows.push({ label, value: rawValue });
                return;
            }

            if (label === 'メーカー') {
                const parts: string[] = [];
                for (const entry of links) {
                    const studioName = normalizeStudioName(entry.text);
                    authors.push({ name: studioName, url: entry.url });
                    parts.push(entry.url ? `<a href="${entry.url}">${studioName}</a>` : studioName);
                }
                if (parts.length > 0) {
                    infoRows.push({ label, value: parts.join(' ') });
                } else {
                    const studioName = normalizeStudioName(rawValue);
                    authors.push({ name: studioName });
                    infoRows.push({ label, value: studioName });
                }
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
                    parts.push(entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text);
                }
                if (parts.length > 0) {
                    infoRows.push({ label, value: parts.join(' ') });
                } else {
                    infoRows.push({ label, value: rawValue });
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

        let coverUrl = $('#sample-video a[name="package-image"]').first().attr('href')?.trim() || $('#sample-video img').first().attr('src')?.trim();
        const sampleImages: string[] = [];
        const seenSamples = new Set<string>();

        $('#sample-image-block img').each((_, imgEl) => {
            const src = $(imgEl).attr('data-lazy')?.trim() || $(imgEl).attr('src')?.trim();
            if (!src) {
                return;
            }
            if (/ps\.jpg$/i.test(src)) {
                if (!coverUrl) {
                    coverUrl = src.replace(/ps\.jpg$/i, 'pl.jpg');
                }
                return;
            }
            if (/pl\.jpg$/i.test(src)) {
                if (!coverUrl) {
                    coverUrl = src;
                }
                return;
            }
            const fullUrl = upgradeSampleUrl(src);
            if (!seenSamples.has(fullUrl)) {
                seenSamples.add(fullUrl);
                sampleImages.push(fullUrl);
            }
        });

        if (coverUrl && /ps\.jpg$/i.test(coverUrl)) {
            coverUrl = coverUrl.replace(/ps\.jpg$/i, 'pl.jpg');
        }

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
            guid: `fanza:mono:dvd:${cid}`,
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
        throw new Error(`Failed to fetch FANZA mono DVD item: ${cid}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/mono/dvd/:filterType/:id', '/mono/dvd'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/fanza/mono/dvd/maker/45914',
    parameters: {
        filterType: 'Optional filter type: `maker`, `label`, `series`, `actress`, `genre`, `director`',
        id: 'Filter numeric ID, e.g. `45914` from `www.dmm.co.jp/mono/dvd/-/list/=/article=maker/id=45914/sort=begin/`',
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
            source: ['www.dmm.co.jp/mono/dvd/-/list/*', 'www.dmm.co.jp/mono/dvd/'],
            target: '/mono/dvd',
        },
    ],
    name: 'Mono DVD List',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const filterType = ctx.req.param('filterType')?.toLowerCase();
        const id = ctx.req.param('id');

        if (filterType) {
            if (!VALID_FILTERS.has(filterType)) {
                throw new InvalidParameterError(`Unsupported FANZA mono DVD filter type: ${filterType}.`);
            }
            if (!id || !/^\d+$/.test(id)) {
                throw new InvalidParameterError(`Invalid FANZA mono DVD ${filterType} ID: ${id ?? ''}. Expected a numeric ID.`);
            }
        }

        const limit = getRouteLimit(ctx, 20);
        const listUrl = filterType && id ? `${SITE_URL}/mono/dvd/-/list/=/article=${filterType}/id=${id}/sort=begin/` : `${SITE_URL}/mono/dvd/-/list/=/sort=begin/`;

        const html = await ofetch<string>(listUrl, { headers: REQUEST_HEADERS });
        const $ = load(html);

        const rawPageTitle = $('title').first().text().split(' - ')[0]?.trim() || '';
        const isGenericTitle = !rawPageTitle || /アダルトDVD|通販|FANZA/i.test(rawPageTitle);
        const feedTitle = filterType && id && !isGenericTitle ? normalizeStudioName(rawPageTitle) : filterType && id ? `${filterType} ${id}` : 'FANZA 通販';

        const seen = new Set<string>();
        const entries: Array<{ cid: string; title: string }> = [];

        $('#list li, .d-item li').each((_, el) => {
            if (entries.length >= limit) {
                return;
            }
            const $el = $(el);
            const href = $el.find('a[href*="cid="]').first().attr('href')?.trim() || '';
            const match = /cid=([^/&?#]+)/i.exec(href);
            if (!match) {
                return;
            }
            const cid = match[1];
            if (seen.has(cid)) {
                return;
            }
            seen.add(cid);
            const title = $el.find('.txt').first().text().trim() || $el.find('img').first().attr('alt')?.trim() || cid;
            entries.push({ cid, title });
        });

        const items = await pMap(entries, (entry) => fetchMonoDetail(entry.cid, entry.title), { concurrency: 5 });

        return {
            title: feedTitle,
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
