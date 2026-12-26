import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

const SITE_URL = 'https://www.dorceltv.com';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

function pickBestCover(html: string, videoId: string): string | undefined {
    const regex = new RegExp(`https?://[\\w.-]*cdn-medias\\.com/pics/scene/[^"'\\s<>),]+/${videoId}_1_scenedefault[^_]*_1_(\\d+)_(\\d+)_[^"'\\s<>),]+\\.(?:jpg|jpeg|webp)`, 'gi');
    let bestUrl: string | undefined;
    let bestWidth = 0;

    for (const match of html.matchAll(regex)) {
        const width = Number(match[1] ?? 0);
        if (width < bestWidth) {
            continue;
        }
        bestWidth = width;
        bestUrl = match[0];
    }

    return bestUrl;
}

function pickBestGalleryImages(html: string): string[] {
    const regex = /https?:\/\/[\w.-]*cdn-medias\.com\/pics\/gallery\/[^"'\s<>),]+_gallery(\d+)_1_(\d+)_(\d+)_[^"'\s<>),]+\.(?:jpg|jpeg|webp)/gi;
    const byIndex = new Map<number, { width: number; url: string }>();

    for (const match of html.matchAll(regex)) {
        const index = Number(match[1] ?? -1);
        const width = Number(match[2] ?? 0);
        if (index < 0) {
            continue;
        }
        const existing = byIndex.get(index);
        if (!existing || width > existing.width) {
            byIndex.set(index, { width, url: match[0] });
        }
    }

    return [...byIndex].toSorted((a, b) => a[0] - b[0]).map(([, value]) => value.url);
}

function pickHqPreview(html: string, videoId: string): string | undefined {
    const regex = new RegExp(`https?://[\\w.-]*cdn-medias\\.com/pics/scene/[^"'\\s<>),]+/${videoId}_1_hqpreview[^"'\\s<>),]*\\.webp`, 'i');
    return regex.exec(html)?.[0];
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

async function fetchVideoDetail(link: string, listHqPreview?: string): Promise<DataItem> {
    const cached = await cache.tryGet(`dorceltv:video:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const idMatch = /\/videos\/(\d+)\//.exec(link);
        const videoId = idMatch?.[1] ?? '';

        const coverUrl = (videoId ? pickBestCover(html, videoId) : undefined) || $('meta[property="og:image"]').attr('content')?.trim();
        const galleryImages = pickBestGalleryImages(html).filter((url) => url !== coverUrl);
        const hqPreview = listHqPreview || (videoId ? pickHqPreview(html, videoId) : undefined);

        const dateText = $('.publish_date').first().text().trim();

        const seenAuthors = new Set<string>();
        const authors: Array<{ name: string; url?: string }> = [];
        const $actressContainer = $('.actress').first();
        $actressContainer.find('a').each((_, el) => {
            const $el = $(el);
            const name = $el.text().trim();
            const href = $el.attr('href');
            if (!name || seenAuthors.has(name)) {
                return;
            }
            seenAuthors.add(name);
            authors.push({
                name,
                url: href ? new URL(href, SITE_URL).href : undefined,
            });
        });

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (galleryImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(galleryImages));
        } else if (hqPreview && hqPreview !== coverUrl) {
            descriptionParts.push(`<p><img src="${hqPreview}" /></p>`);
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        if (dateText) {
            const pubDate = parseDate(dateText, 'MMMM D, YYYY') ?? parseDate(dateText);
            if (pubDate) {
                item.pubDate = pubDate;
            }
        }
        if (authors.length > 0) {
            item.author = authors;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch DorcelTV video: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: ['/videos', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/dorceltv/videos',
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
            source: ['www.dorceltv.com/', 'www.dorceltv.com/en', 'www.dorceltv.com/en/videos', 'www.dorceltv.com/videos', 'www.dorceltv.com/fr', 'www.dorceltv.com/fr/videos'],
            target: '/videos',
        },
    ],
    name: 'Latest Videos',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const listUrl = `${SITE_URL}/en/videos`;
        const html = await ofetch<string>(listUrl);
        const $ = load(html);

        const videoMap = new Map<string, { url: string; hqPreview?: string }>();

        $('a[href*="/videos/"]').each((_, el) => {
            const $el = $(el);
            const href = $el.attr('href')?.trim();
            if (!href) {
                return;
            }
            const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
            if (!/^https:\/\/www\.dorceltv\.com\/en\/videos\/\d+\/[^/?#]+$/.test(url)) {
                return;
            }
            const previewUrl = $el.find('[data-hq-preview]').first().attr('data-hq-preview')?.trim() || $el.find('[data-preview]').first().attr('data-preview')?.trim();

            const existing = videoMap.get(url);
            if (existing) {
                if (!existing.hqPreview && previewUrl) {
                    existing.hqPreview = previewUrl;
                }
                return;
            }
            if (videoMap.size >= limit) {
                return;
            }
            videoMap.set(url, { url, hqPreview: previewUrl });
        });

        const videos = [...videoMap.values()];
        const items = await pMap(videos, (video) => fetchVideoDetail(video.url, video.hqPreview), { concurrency: 5 });

        return {
            title: 'DorcelTV - Latest Videos',
            link: listUrl,
            language: 'en',
            item: items,
        };
    },
};
