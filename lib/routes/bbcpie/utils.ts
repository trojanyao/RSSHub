import type { CheerioAPI } from 'cheerio';
import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://bbcpie.com';

interface VideoActorLd {
    name?: string;
    url?: string;
}

interface VideoObjectLd {
    '@type'?: string;
    name?: string;
    url?: string;
    description?: string;
    thumbnailUrl?: string | string[];
    datePublished?: string;
    uploadDate?: string;
    actor?: VideoActorLd | VideoActorLd[];
    genre?: string | string[];
}

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export function extractVideoPaths(html: string, limit: number, sectionHeading?: string): { pageTitle: string; videoPaths: string[] } {
    const $ = load(html);
    const pageTitle = $('h1').first().text().trim() || $('title').text().trim();
    const seen = new Set<string>();
    const videoPaths: string[] = [];

    const heading = sectionHeading
        ? $('h2, h3')
              .toArray()
              .find((el) => $(el).text().toLowerCase().includes(sectionHeading.toLowerCase()))
        : undefined;
    const containerAnchors = heading ? $(heading).parent().parent().find('a[href^="/video/"]') : undefined;
    const anchors = containerAnchors && containerAnchors.length > 0 ? containerAnchors : $('a[href^="/video/"]');

    anchors.each((_, el) => {
        if (videoPaths.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href || !/^\/video\/[\w-]+$/.test(href) || seen.has(href)) {
            return;
        }
        seen.add(href);
        videoPaths.push(href);
    });

    return { pageTitle, videoPaths };
}

function findVideoObject($: CheerioAPI): VideoObjectLd | undefined {
    for (const el of $('script[type="application/ld+json"]').toArray()) {
        const raw = $(el).html();
        if (!raw) {
            continue;
        }
        try {
            const parsed = JSON.parse(raw) as VideoObjectLd;
            if (parsed['@type'] === 'VideoObject') {
                return parsed;
            }
        } catch {
            continue;
        }
    }
    return undefined;
}

function normalizeArray<T>(value: T | T[] | undefined): T[] {
    if (!value) {
        return [];
    }
    return Array.isArray(value) ? value : [value];
}

export async function fetchVideoDetail(videoPath: string): Promise<DataItem> {
    const link = `${SITE_URL}${videoPath}`;

    const cached = await cache.tryGet(`bbcpie:video:${videoPath}`, async () => {
        const html = await ofetch(link);
        const $ = load(html);
        const videoLd = findVideoObject($);

        const title = videoLd?.name || $('h1').first().text().trim() || videoPath.replace('/video/', '');
        const desc = videoLd?.description?.trim() || $('meta[name="description"]').attr('content')?.trim();
        const thumbnails = normalizeArray(videoLd?.thumbnailUrl).filter(Boolean);
        const coverUrl = thumbnails[0] || $('meta[property="og:image"]').attr('content');
        const previewImages = thumbnails.slice(1);

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (desc) {
            descriptionParts.push(`<p>${desc}</p>`);
        }
        if (previewImages.length > 0) {
            const columns = 2;
            const rows: string[] = [];
            for (let i = 0; i < previewImages.length; i += columns) {
                const cells = previewImages
                    .slice(i, i + columns)
                    .map((imgUrl) => `<td align="center" valign="middle" style="text-align:center;vertical-align:middle;"><img src="${imgUrl}" /></td>`)
                    .join('');
                rows.push(`<tr>${cells}</tr>`);
            }
            descriptionParts.push(`<table><tbody>${rows.join('')}</tbody></table>`);
        }

        const authors = normalizeArray(videoLd?.actor)
            .filter((actor): actor is { name: string; url?: string } => Boolean(actor?.name))
            .map((actor) => ({
                name: actor.name,
                url: actor.url,
            }));

        const categories = [...new Set(normalizeArray(videoLd?.genre).filter(Boolean))];
        const pubDateStr = videoLd?.datePublished || videoLd?.uploadDate;

        const item: DataItem = {
            title,
            link,
            guid: `bbcpie:${videoPath}`,
            description: descriptionParts.join(''),
        };

        if (pubDateStr) {
            item.pubDate = parseDate(pubDateStr);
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
        throw new Error(`Failed to fetch BBC Pie video: ${videoPath}`);
    }

    return cached;
}

export function buildVideoItems(videoPaths: string[]): Promise<DataItem[]> {
    return pMap(videoPaths, (videoPath) => fetchVideoDetail(videoPath), { concurrency: 5 });
}
