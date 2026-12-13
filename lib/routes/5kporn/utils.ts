import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';

export const SITE_URL = 'https://www.5kporn.com';

export interface SearchResponse {
    status?: string;
    total?: number;
    html?: string;
}

export function extractEpisodeUrls(html: string, limit: number): { pageTitle: string; episodeUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('title').text().split('|', 1)[0]?.trim() || $('h1').first().text().trim() || '';
    const seen = new Set<string>();
    const episodeUrls: string[] = [];

    $('a[href*="/episodes/"]').each((_, el) => {
        if (episodeUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.5kporn\.com\/episodes\/[\w-]+\/\d+$/.test(url) || seen.has(url)) {
            return;
        }
        seen.add(url);
        episodeUrls.push(url);
    });

    return { pageTitle, episodeUrls };
}

export async function fetchEpisodeDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`5kporn:episode:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || $('title').text().split('|', 1)[0]?.trim() || link;
        const posterMatch = /https:\/\/tour-cdn\.5kporn\.com\/episodes\/\d+\/poster_image\/[^"'\s<>)]+/.exec(html);
        const coverUrl = posterMatch?.[0];

        const sampleImages = [
            ...new Set(
                $('img')
                    .toArray()
                    .map((el) => $(el).attr('src') || $(el).attr('data-src'))
                    .filter((src): src is string => typeof src === 'string' && src.includes('tour-cdn.5kporn.com/episodes/') && src !== coverUrl)
            ),
        ];

        const seenAuthors = new Set<string>();
        const authors: Array<{ name: string; url: string }> = [];
        $('a[href*="/models/"]').each((_, el) => {
            const $el = $(el);
            const name = $el.text().trim();
            const href = $el.attr('href');
            if (!name || !href || seenAuthors.has(name)) {
                return;
            }
            const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
            seenAuthors.add(name);
            authors.push({ name, url });
        });

        const seriesMatch = /\/episodes\/([\w-]+)\/\d+$/.exec(link);
        const categories = seriesMatch?.[1] ? [seriesMatch[1]] : [];

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        for (const imgUrl of sampleImages) {
            descriptionParts.push(`<p><img src="${imgUrl}" /></p>`);
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        if (authors.length > 0) {
            item.author = authors;
        }
        if (categories.length > 0) {
            item.category = categories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch 5Kporn episode: ${link}`);
    }

    return cached;
}

export function buildEpisodeItems(episodeUrls: string[]): Promise<DataItem[]> {
    return pMap(episodeUrls, (episodeUrl) => fetchEpisodeDetail(episodeUrl), { concurrency: 5 });
}
