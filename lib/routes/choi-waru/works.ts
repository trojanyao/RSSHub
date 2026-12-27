import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.choi-waru.com';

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

async function fetchWorkDetail(link: string, fallbackTitle: string): Promise<DataItem> {
    const cached = await cache.tryGet(`choi-waru:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || fallbackTitle;

        const images: string[] = [];
        const seenImages = new Set<string>();
        $('.swiper-slide img').each((_, el) => {
            const $img = $(el);
            const raw = $img.attr('data-src')?.trim() || $img.attr('src')?.trim() || '';
            if (!raw || raw.startsWith('data:')) {
                return;
            }
            const url = raw.startsWith('http') ? raw : new URL(raw, SITE_URL).href;
            if (seenImages.has(url)) {
                return;
            }
            seenImages.add(url);
            images.push(url);
        });

        if (images.length === 0) {
            const ogImage = $('meta[property="og:image"]').attr('content')?.trim();
            if (ogImage) {
                images.push(ogImage);
            }
        }

        let streamDateStr: string | undefined;
        let dvdDateStr: string | undefined;
        let actorText: string | undefined;
        let makerText: string | undefined;
        const categories: string[] = [];
        const seenCategories = new Set<string>();

        $('dl .integer-height').each((_, el) => {
            const $el = $(el);
            const label = $el.find('dt').first().text().trim();
            const $dd = $el.find('dd').first();
            const text = $dd.text().replaceAll(/\s+/g, ' ').trim();

            switch (label) {
                case '動画配信日': {
                    const match = /(\d{4}\/\d{1,2}\/\d{1,2})/.exec(text);
                    if (match?.[1]) {
                        streamDateStr = match[1];
                    }
                    break;
                }
                case 'DVD発売日': {
                    const match = /(\d{4}\/\d{1,2}\/\d{1,2})/.exec(text);
                    if (match?.[1]) {
                        dvdDateStr = match[1];
                    }
                    break;
                }
                case 'メーカー':
                    if (text) {
                        makerText = text;
                        if (!seenCategories.has(text)) {
                            seenCategories.add(text);
                            categories.push(text);
                        }
                    }
                    break;
                case '出演':
                case '出演者':
                    if (text) {
                        actorText = text;
                    }
                    break;
                case 'ジャンル':
                    $dd.find('a').each((__, aEl) => {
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

        const [coverUrl, ...galleryImages] = images;
        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (galleryImages.length === 1) {
            descriptionParts.push(`<p><img src="${galleryImages[0]}" /></p>`);
        } else if (galleryImages.length > 1) {
            descriptionParts.push(renderTwoColumnGrid(galleryImages));
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        const dateStr = streamDateStr || dvdDateStr;
        if (dateStr) {
            item.pubDate = timezone(parseDate(dateStr, 'YYYY/MM/DD'), +9);
        }
        const author = actorText || makerText;
        if (author) {
            item.author = author;
        }
        if (categories.length > 0) {
            item.category = categories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch DANDY GROUP work: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/:maker?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/choi-waru',
    parameters: {
        maker: 'Optional maker slug: `dandy`, `cosmos`, `yonaka`, `dekoboko`, `assmi`, `yuuyake`, `murikuri`, `sun`, `yariman` (omit for all brands)',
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
            source: ['www.choi-waru.com/'],
            target: '/',
        },
        {
            source: ['www.choi-waru.com/:maker'],
            target: '/:maker',
        },
    ],
    name: 'Works',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const maker = ctx.req.param('maker')?.trim();
        const limit = getRouteLimit(ctx, 20);
        const listUrl = maker ? `${SITE_URL}/${encodeURIComponent(maker)}/` : `${SITE_URL}/`;

        const html = await ofetch<string>(listUrl);
        const $ = load(html);

        const docTitle = $('title').text().trim();
        const seen = new Set<string>();
        const entries: Array<{ link: string; title: string }> = [];

        $('ul.works_list > li > a').each((_, el) => {
            if (entries.length >= limit) {
                return;
            }
            const $a = $(el);
            const href = $a.attr('href')?.trim();
            if (!href) {
                return;
            }
            const link = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
            if (seen.has(link)) {
                return;
            }
            seen.add(link);
            const title = $a.find('h3').first().text().trim() || link;
            entries.push({ link, title });
        });

        const items = await pMap(entries, (entry) => fetchWorkDetail(entry.link, entry.title), { concurrency: 5 });

        const cleanedMaker = docTitle.split(/[|｜-]/)[0]?.trim() || maker;
        return {
            title: maker ? `DANDY GROUP | ${cleanedMaker}` : 'DANDY GROUP',
            link: listUrl,
            language: 'ja',
            item: items,
        };
    },
};
