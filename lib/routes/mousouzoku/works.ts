import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.mousouzoku-av.com';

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

async function fetchWorkDetail(link: string, fallbackTitle: string): Promise<DataItem> {
    const cached = await cache.tryGet(`mousouzoku:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1.ttl-works').first().text().trim() || fallbackTitle || link;

        const infoRows: Array<{ label: string; value: string }> = [];
        const authors: Array<{ name: string; url?: string }> = [];
        const categories: string[] = [];
        let pubDate: Date | undefined;

        $('dl')
            .first()
            .find('dt')
            .each((_, dtEl) => {
                const label = $(dtEl).text().trim();
                const $dd = $(dtEl).next('dd');
                if (!label || $dd.length === 0) {
                    return;
                }

                const items = $dd
                    .find('.btn-inner')
                    .toArray()
                    .map((el) => {
                        const $el = $(el);
                        const text = $el.text().trim();
                        const href = $el.attr('href')?.trim();
                        return {
                            text,
                            url: href ? new URL(href, SITE_URL).href : undefined,
                        };
                    })
                    .filter((entry) => Boolean(entry.text));

                if (label === '発売日') {
                    const dateText = items[0]?.text || $dd.text().trim();
                    if (dateText) {
                        const parsed = parseDate(dateText, 'YYYY年M月D日') ?? parseDate(dateText);
                        if (parsed) {
                            pubDate = timezone(parsed, +9);
                        }
                        infoRows.push({ label, value: dateText });
                    }
                    return;
                }

                if (label === '出演者') {
                    const seen = new Set<string>();
                    const parts: string[] = [];
                    for (const entry of items) {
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
                    for (const entry of items) {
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

                if (items.length > 0) {
                    const parts = items.map((entry) => (entry.url ? `<a href="${entry.url}">${entry.text}</a>` : entry.text));
                    infoRows.push({ label, value: parts.join(' ') });
                    return;
                }

                const plainText = $dd.text().replaceAll(/\s+/g, ' ').trim();
                if (plainText) {
                    infoRows.push({ label, value: plainText });
                }
            });

        const imageUrls = [
            ...new Set(
                $('a.tmb-img')
                    .toArray()
                    .map((el) => $(el).attr('href')?.trim())
                    .filter((href): href is string => Boolean(href))
                    .map((href) => new URL(href, SITE_URL).href)
            ),
        ];

        const [coverUrl, ...galleryImages] = imageUrls;
        const trailerUrl = $('a.js-sample-movie-content').first().attr('data-movie-path')?.trim();

        const descriptionParts: string[] = [];
        const infoHtml = renderInfoTable(infoRows);
        if (infoHtml) {
            descriptionParts.push(infoHtml);
        }
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (galleryImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(galleryImages));
        } else if (trailerUrl) {
            const posterAttr = coverUrl ? ` poster="${coverUrl}"` : '';
            descriptionParts.push(`<p><video controls preload="none"${posterAttr} src="${trailerUrl}"></video></p>`);
        }

        const item: DataItem = {
            title,
            link,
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
        throw new Error(`Failed to fetch Mousouzoku work: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/works/list/:type/:id?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/mousouzoku/works/list/maker/272',
    parameters: {
        type: 'List type, e.g. `release`, `reserve`, `maker`, `genre`, `date` (defaults to `release`)',
        id: 'Optional ID for `maker`, `genre`, or `date` lists',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.mousouzoku-av.com/works/list/:type/:id', 'www.mousouzoku-av.com/works/list/:type/:id/'],
            target: '/works/list/:type/:id',
        },
        {
            source: ['www.mousouzoku-av.com/works/list/:type', 'www.mousouzoku-av.com/works/list/:type/'],
            target: '/works/list/:type',
        },
        {
            source: ['www.mousouzoku-av.com/top/', 'www.mousouzoku-av.com/'],
            target: '/works/list/release',
        },
    ],
    name: 'Works List',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const type = ctx.req.param('type') || 'release';
        const id = ctx.req.param('id');
        const limit = getRouteLimit(ctx, 20);

        const listPath = id ? `/works/list/${type}/${id}/` : `/works/list/${type}/`;
        const listUrl = `${SITE_URL}${listPath}`;
        const html = await ofetch<string>(listUrl);
        const $ = load(html);

        const makerName = $('.tx-maker-name').first().text().trim();
        const pageTitle = $('title').first().text().split('|')[0]?.trim();
        const feedTitle = makerName ? `妄想族 - ${makerName}` : pageTitle ? `妄想族 - ${pageTitle}` : '妄想族';
        const feedDescription = $('.tx-maker-description').first().text().trim() || $('meta[name="description"]').attr('content')?.trim();

        const seen = new Set<string>();
        const works: Array<{ url: string; title: string }> = [];

        $('a.bx-works-detail').each((_, el) => {
            if (works.length >= limit) {
                return;
            }
            const $el = $(el);
            const href = $el.attr('href')?.trim();
            if (!href) {
                return;
            }
            const url = new URL(href, SITE_URL).href;
            if (seen.has(url)) {
                return;
            }
            seen.add(url);
            const title = $el.find('.works-detail-title').text().trim() || $el.find('img').attr('alt')?.trim() || url;
            works.push({ url, title });
        });

        const items = await pMap(works, (work) => fetchWorkDetail(work.url, work.title), { concurrency: 5 });

        return {
            title: feedTitle,
            link: listUrl,
            description: feedDescription,
            language: 'ja',
            item: items,
        };
    },
};
