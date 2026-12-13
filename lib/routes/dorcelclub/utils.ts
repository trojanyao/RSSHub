import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.dorcelclub.com';

export function extractSceneUrls(html: string, limit: number): { pageTitle: string; sceneUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('h1').first().text().trim() || $('title').text().split(' - ', 1)[0]?.trim() || '';
    const seen = new Set<string>();
    const sceneUrls: string[] = [];

    $('a[href*="/en/scene/"]').each((_, el) => {
        if (sceneUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.dorcelclub\.com\/en\/scene\/\d+\/[^/?#]+$/.test(url) || seen.has(url)) {
            return;
        }
        seen.add(url);
        sceneUrls.push(url);
    });

    return { pageTitle, sceneUrls };
}

function pickBestCover(html: string, sceneId: string): string | undefined {
    const regex = new RegExp(`https?://[\\w.-]*cdn-medias\\.com/pics/scene/[^"'\\s<>),]+/${sceneId}_1_scenedefault[^_]*_1_(\\d+)_(\\d+)_[^"'\\s<>),]+\\.(?:jpg|jpeg|webp)`, 'gi');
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

export async function fetchSceneDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`dorcelclub:scene:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const idMatch = /\/en\/scene\/(\d+)\//.exec(link);
        const sceneId = idMatch?.[1] ?? '';

        const coverUrl = (sceneId ? pickBestCover(html, sceneId) : undefined) || $('meta[property="og:image"]').attr('content')?.trim();
        const galleryImages = pickBestGalleryImages(html).filter((url) => url !== coverUrl);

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

        if (authors.length === 0) {
            const rawCast = $actressContainer.text().trim();
            for (const rawName of rawCast.split('|')) {
                const name = rawName.trim();
                if (!name || seenAuthors.has(name)) {
                    continue;
                }
                seenAuthors.add(name);
                authors.push({ name });
            }
        }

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
        throw new Error(`Failed to fetch DorcelClub scene: ${link}`);
    }

    return cached;
}

export function buildSceneItems(sceneUrls: string[]): Promise<DataItem[]> {
    return pMap(sceneUrls, (sceneUrl) => fetchSceneDetail(sceneUrl), { concurrency: 5 });
}
