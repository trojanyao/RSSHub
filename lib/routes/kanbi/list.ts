import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem, Route } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

const SITE_URL = 'https://www.kanbi-av.com';

function toOriginalImageUrl(src: string): string {
    const resolved = src.startsWith('http') ? src : new URL(src, SITE_URL).href;
    const queryIndex = resolved.indexOf('?');
    return queryIndex === -1 ? resolved : resolved.slice(0, queryIndex);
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

async function fetchProductDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`kanbi:product:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('#product-title-sp .row').first().text().trim() || $('.breadcrumb-item').last().text().trim() || link;

        let coverUrl: string | undefined;
        const galleryImages: string[] = [];
        const seenImages = new Set<string>();

        $('#sample-img-pc .bx-sample-image-list li img').each((index, el) => {
            const src = $(el).attr('src')?.trim();
            if (!src) {
                return;
            }
            const imgUrl = toOriginalImageUrl(src);
            if (seenImages.has(imgUrl)) {
                return;
            }
            seenImages.add(imgUrl);

            const alt = $(el).attr('alt')?.trim() ?? '';
            if (!coverUrl && (alt === 'package' || index === 0)) {
                coverUrl = imgUrl;
            } else {
                galleryImages.push(imgUrl);
            }
        });

        const authors: Array<{ name: string; url?: string }> = [];
        const seenAuthors = new Set<string>();
        const categories: string[] = [];
        const seenCategories = new Set<string>();
        let dateText = '';

        $('#product-info-detail dt').each((_, dtEl) => {
            const label = $(dtEl).text().trim();
            const $dd = $(dtEl).next('dd');
            if ($dd.length === 0) {
                return;
            }

            switch (label) {
                case '出演者':
                    $dd.find('a').each((__, aEl) => {
                        const $a = $(aEl);
                        const name = $a.text().trim();
                        const href = $a.attr('href');
                        if (!name || seenAuthors.has(name)) {
                            return;
                        }
                        seenAuthors.add(name);
                        authors.push({
                            name,
                            url: href ? new URL(href, SITE_URL).href : undefined,
                        });
                    });
                    break;
                case '発売日':
                    dateText = $dd.text().trim();
                    break;
                case 'レーベル':
                case 'シリーズ':
                case 'ジャンル':
                    $dd.find('a').each((__, aEl) => {
                        const tag = $(aEl).text().trim();
                        if (!tag || seenCategories.has(tag)) {
                            return;
                        }
                        seenCategories.add(tag);
                        categories.push(tag);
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
        if (galleryImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(galleryImages));
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        if (dateText) {
            const parsed = timezone(parseDate(dateText, 'YYYY/MM/DD'), +9);
            if (parsed) {
                item.pubDate = parsed;
            }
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
        throw new Error(`Failed to fetch KANBi product: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: '/list/:type?/:id?',
    categories: ['multimedia'],
    example: '/kanbi/list/all/on_sale',
    parameters: {
        type: 'List type: `all`, `actress`, `label`, `series`, `genre`, `date` (default: `all`)',
        id: 'List identifier: `on_sale` or `reservation` for `all`, or UUID/date for other types (default: `on_sale`)',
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
            source: ['www.kanbi-av.com/list/:type/:id'],
            target: '/list/:type/:id',
        },
        {
            source: ['www.kanbi-av.com/'],
            target: '/list/all/on_sale',
        },
    ],
    name: 'Works List',
    maintainers: ['trojanyao'],
    handler: async (ctx) => {
        const type = ctx.req.param('type') || 'all';
        const id = ctx.req.param('id') || 'on_sale';
        const limit = getRouteLimit(ctx, 20);
        const listUrl = `${SITE_URL}/list/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;

        const html = await ofetch<string>(listUrl);
        const $ = load(html);

        const rawTitle =
            $('title').text().split('|', 1)[0]?.trim() ||
            $('h1, h2')
                .first()
                .text()
                .replaceAll(/^-+\s*|\s*-+$/g, '')
                .trim() ||
            '作品一覧';
        const seen = new Set<string>();
        const productUrls: string[] = [];

        $('a[href*="/product/detail/"]').each((_, el) => {
            if (productUrls.length >= limit) {
                return;
            }
            const href = $(el).attr('href');
            if (!href) {
                return;
            }
            const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
            if (!/^https:\/\/www\.kanbi-av\.com\/product\/detail\/[^/?#]+$/.test(url) || seen.has(url)) {
                return;
            }
            seen.add(url);
            productUrls.push(url);
        });

        const items = await pMap(productUrls, (productUrl) => fetchProductDetail(productUrl), { concurrency: 5 });

        return {
            title: !rawTitle || rawTitle === '作品一覧' ? 'KANBi' : `KANBi | ${rawTitle}`,
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
