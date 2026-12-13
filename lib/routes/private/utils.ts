import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.private.com';

export function extractSceneUrls(html: string, limit: number): { pageTitle: string; sceneUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('h1').first().text().trim() || $('title').text().split(' - ', 1)[0]?.trim() || '';
    const seen = new Set<string>();
    const sceneUrls: string[] = [];

    $('a[href*="/scene/"]').each((_, el) => {
        if (sceneUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.private\.com\/scene\/[^/?#]+\/\d+\/?$/.test(url)) {
            return;
        }
        const normalized = url.replace(/\/$/, '');
        if (seen.has(normalized)) {
            return;
        }
        seen.add(normalized);
        sceneUrls.push(normalized);
    });

    return { pageTitle, sceneUrls };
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
    const cached = await cache.tryGet(`private:scene:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const coverUrl = $('meta[property="og:image"]').attr('content')?.trim();
        const uploadDate = $('meta[itemprop="uploadDate"]').first().attr('content')?.trim();

        const sampleImages = [
            ...new Set(
                $('a[href*="Fullwatermarked"]')
                    .toArray()
                    .map((el) => $(el).attr('href'))
                    .filter((href): href is string => typeof href === 'string' && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(href) && href !== coverUrl)
            ),
        ];

        const seenAuthors = new Set<string>();
        const authors: Array<{ name: string; url: string }> = [];
        $('.tag-models a[href*="/pornstar/"]').each((_, el) => {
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

        const categories = [
            ...new Set(
                $('.tag-sites a, .tag-tags a')
                    .toArray()
                    .map((el) => $(el).text().trim())
                    .filter(Boolean)
            ),
        ];

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (sampleImages.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(sampleImages));
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        if (uploadDate) {
            item.pubDate = parseDate(uploadDate);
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
        throw new Error(`Failed to fetch Private scene: ${link}`);
    }

    return cached;
}

export function buildSceneItems(sceneUrls: string[]): Promise<DataItem[]> {
    return pMap(sceneUrls, (sceneUrl) => fetchSceneDetail(sceneUrl), { concurrency: 5 });
}
