import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://deeps.net/';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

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

function parseDottedDate(text: string): string | undefined {
    const match = /(\d{4})\.(\d{1,2})\.(\d{1,2})/.exec(text);
    if (!match) {
        return undefined;
    }
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

async function fetchWorkDetail(link: string, fallbackCover?: string, fallbackDate?: string): Promise<DataItem> {
    const cached = await cache.tryGet(`deeps:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const rawCover = $('img.pc222, img.sma01').first().attr('src')?.trim();
        const coverUrl = rawCover ? new URL(rawCover, link).href : fallbackCover;

        const sampleUrls = [
            ...new Set(
                $('ul.sample_img img')
                    .toArray()
                    .map((el) => $(el).attr('src')?.trim())
                    .filter((src): src is string => Boolean(src))
                    .map((src) => new URL(src, link).href)
                    .filter((url) => url !== coverUrl)
            ),
        ];

        let dateStr: string | undefined;
        let authorText: string | undefined;
        const categories: string[] = [];
        const seenCategories = new Set<string>();

        $('table tr').each((_, tr) => {
            const $tr = $(tr);
            const label = $tr.find('th').first().text().trim();
            const $td = $tr.find('td').first();
            const text = $td.text().replaceAll(/\s+/g, ' ').trim();
            if (!label || !text) {
                return;
            }

            switch (label) {
                case '発売日':
                    dateStr = parseDottedDate(text);
                    break;
                case '出演':
                    authorText = text;
                    break;
                case 'シリーズ':
                case 'タイプ・職業':
                case 'カテゴリ':
                    $td.find('a').each((__, aEl) => {
                        const tag = $(aEl).text().trim();
                        if (tag && !seenCategories.has(tag)) {
                            seenCategories.add(tag);
                            categories.push(tag);
                        }
                    });
                    break;
                default:
                    break;
            }
        });

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (sampleUrls.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(sampleUrls));
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        const finalDate = dateStr || fallbackDate;
        if (finalDate) {
            item.pubDate = timezone(parseDate(finalDate, 'YYYY-MM-DD'), +9);
        }
        if (authorText) {
            item.author = authorText;
        }
        if (categories.length > 0) {
            item.category = categories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch DEEP'S work: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/works', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/deeps/works',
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
            source: ['deeps.net/'],
            target: '/works',
        },
    ],
    name: '新作',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const html = await ofetch<string>(SITE_URL);
        const $ = load(html);

        const $section = $('section.product_list_wrap')
            .filter((_, el) => $(el).children('h2').first().text().trim() === '新作')
            .first();

        const seen = new Set<string>();
        const entries: Array<{ link: string; cover?: string; date?: string }> = [];

        $section.find('ul.list_box > li').each((_, li) => {
            if (entries.length >= limit) {
                return;
            }
            const $li = $(li);
            const href = $li.find('a').first().attr('href')?.trim();
            if (!href) {
                return;
            }
            const link = new URL(href, SITE_URL).href;
            if (seen.has(link)) {
                return;
            }
            seen.add(link);
            const rawCover = $li.find('img').first().attr('src')?.trim();
            const cover = rawCover ? new URL(rawCover, SITE_URL).href : undefined;
            const date = parseDottedDate($li.find('.hatubai').first().text());
            entries.push({ link, cover, date });
        });

        const items = await pMap(entries, (entry) => fetchWorkDetail(entry.link, entry.cover, entry.date), { concurrency: 5 });

        return {
            title: "DEEP'S - 新作",
            link: SITE_URL,
            language: 'ja',
            item: items,
        };
    },
};
