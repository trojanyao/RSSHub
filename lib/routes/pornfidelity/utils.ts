import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.pornfidelity.com';

export function extractEpisodeUrls(html: string, limit: number): { pageTitle: string; episodeUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('title').text().split('|', 1)[0]?.trim() || $('h1').first().text().trim() || 'PornFidelity';
    const seen = new Set<string>();
    const episodeUrls: string[] = [];

    $('a[href*="/episodes/"]').each((_, el) => {
        if (episodeUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href')?.trim();
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.pornfidelity\.com\/episodes\/\d+$/.test(url) || seen.has(url)) {
            return;
        }
        seen.add(url);
        episodeUrls.push(url);
    });

    return { pageTitle, episodeUrls };
}

function stripQuery(url: string): string {
    const idx = url.indexOf('?');
    return idx === -1 ? url : url.slice(0, idx);
}

function extractVideoLdJson($: ReturnType<typeof load>): { name?: string; uploadDate?: string } {
    let result: { name?: string; uploadDate?: string } = {};
    $('script[type="application/ld+json"]').each((_, el) => {
        if (result.uploadDate) {
            return;
        }
        try {
            const raw = $(el).text().trim();
            if (!raw) {
                return;
            }
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            if (parsed['@type'] === 'VideoObject') {
                result = {
                    name: typeof parsed.name === 'string' ? parsed.name.trim() : undefined,
                    uploadDate: typeof parsed.uploadDate === 'string' ? parsed.uploadDate.trim() : undefined,
                };
            }
        } catch {
            // ignore malformed ld+json
        }
    });
    return result;
}

function extractGalleryImages(html: string, episodeId: string, coverUrl?: string): string[] {
    if (!episodeId) {
        return [];
    }
    const regex = new RegExp(`https?://[^"'\\s<>)]+/episode/episode_thumb_image_(\\d+)/${episodeId}/[^"'\\s<>)?]+\\.(?:jpg|jpeg|png|webp)`, 'gi');
    const byIndex = new Map<number, string>();
    for (const match of html.matchAll(regex)) {
        const idx = Number(match[1] ?? -1);
        const url = stripQuery(match[0]);
        if (idx >= 0 && url !== coverUrl && !byIndex.has(idx)) {
            byIndex.set(idx, url);
        }
    }
    return [...byIndex].toSorted((a, b) => a[0] - b[0]).map(([, url]) => url);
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

export async function fetchEpisodeDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`pornfidelity:episode:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const ld = extractVideoLdJson($);
        const title = $('h1').first().text().trim() || ld.name || link;
        const idMatch = /\/episodes\/(\d+)$/.exec(link);
        const episodeId = idMatch?.[1] ?? '';

        const rawCover = $('meta[property="og:image"]').attr('content')?.trim();
        const coverUrl = rawCover ? stripQuery(rawCover) : undefined;
        const galleryImages = extractGalleryImages(html, episodeId, coverUrl);

        const authors: Array<{ name: string; url?: string }> = [];
        const seenAuthors = new Set<string>();
        $('a[href*="/models/"]').each((_, el) => {
            const $a = $(el);
            const href = $a.attr('href')?.trim();
            const name = $a.text().trim();
            if (!href || !name || !/\/models\/[^/?#]+$/.test(href) || seenAuthors.has(name)) {
                return;
            }
            seenAuthors.add(name);
            authors.push({
                name,
                url: href.startsWith('http') ? href : new URL(href, SITE_URL).href,
            });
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

        if (ld.uploadDate) {
            item.pubDate = parseDate(ld.uploadDate);
        }
        if (authors.length > 0) {
            item.author = authors;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch PornFidelity episode: ${link}`);
    }

    return cached;
}

export function buildEpisodeItems(episodeUrls: string[]): Promise<DataItem[]> {
    return pMap(episodeUrls, (episodeUrl) => fetchEpisodeDetail(episodeUrl), { concurrency: 5 });
}
