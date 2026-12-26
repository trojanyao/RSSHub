import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://switch1.jp/web';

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

function parseMetaLine(metaText: string): Array<{ label: string; value: string }> {
    const rows: Array<{ label: string; value: string }> = [];
    const parts = metaText
        .split(/[○●]/)
        .map((part) => part.trim())
        .filter(Boolean);

    for (const part of parts) {
        const sepIdx = part.search(/[：:]/);
        if (sepIdx <= 0) {
            continue;
        }
        const label = part.slice(0, sepIdx).trim();
        const value = part.slice(sepIdx + 1).trim();
        if (label && value) {
            rows.push({ label, value });
        }
    }

    return rows;
}

async function fetchWorkDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`switch1:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('#bo_v_title').first().text().replaceAll(/\s+/g, ' ').trim() || link;
        const metaText = $('.sbjB1').first().text().trim();
        const infoRows = metaText ? parseMetaLine(metaText) : [];

        let pubDate: Date | undefined;
        for (const row of infoRows) {
            if (row.label === '発売日') {
                const parsed = parseDate(row.value, 'YYYY/MM/DD') ?? parseDate(row.value);
                if (parsed) {
                    pubDate = timezone(parsed, +9);
                }
            }
        }

        const imageUrls = [
            ...new Set(
                $('#bigphoto img')
                    .toArray()
                    .map((el) => $(el).attr('src')?.trim())
                    .filter((src): src is string => Boolean(src))
                    .map((src) => new URL(src, SITE_URL).href)
            ),
        ];

        const [coverUrl, ...extraImages] = imageUrls;

        const descriptionParts: string[] = [];
        const infoHtml = renderInfoTable(infoRows);
        if (infoHtml) {
            descriptionParts.push(infoHtml);
        }
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (extraImages.length === 1) {
            descriptionParts.push(`<p><img src="${extraImages[0]}" /></p>`);
        } else if (extraImages.length > 1) {
            descriptionParts.push(renderTwoColumnGrid(extraImages));
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        if (pubDate) {
            item.pubDate = pubDate;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch SWITCH work: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/works/:year?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/switch1/works',
    parameters: {
        year: 'Optional release year filter, e.g. `2027` or `2026`',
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
            source: ['switch1.jp/', 'switch1.jp/web', 'switch1.jp/web/bbs/board.php'],
            target: '/works',
        },
    ],
    name: 'Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const yearParam = ctx.req.param('year')?.trim();
        const limit = getRouteLimit(ctx, 20);

        const sca = yearParam ? (yearParam.endsWith('年') ? yearParam : `${yearParam}年`) : undefined;
        const listUrl = sca ? `${SITE_URL}/bbs/board.php?bo_table=works&sca=${encodeURIComponent(sca)}` : `${SITE_URL}/bbs/board.php?bo_table=works`;

        const html = await ofetch<string>(listUrl);
        const $ = load(html);

        const seen = new Set<string>();
        const workUrls: string[] = [];

        $('a[href*="bo_table=works&wr_id="]').each((_, el) => {
            if (workUrls.length >= limit) {
                return;
            }
            const href = $(el).attr('href')?.trim();
            if (!href) {
                return;
            }
            const idMatch = /wr_id=(\d+)/.exec(href);
            if (!idMatch) {
                return;
            }
            const wrId = idMatch[1];
            if (seen.has(wrId)) {
                return;
            }
            seen.add(wrId);
            workUrls.push(`${SITE_URL}/bbs/board.php?bo_table=works&wr_id=${wrId}`);
        });

        const items = await pMap(workUrls, (workUrl) => fetchWorkDetail(workUrl), { concurrency: 5 });

        return {
            title: sca ? `SWITCH - WORKS (${sca})` : 'SWITCH - WORKS',
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
