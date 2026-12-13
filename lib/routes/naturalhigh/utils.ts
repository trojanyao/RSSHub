import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.naturalhigh.co.jp';

const REQUEST_HEADERS = {
    Cookie: 'age_gate=20',
};

export function fetchNaturalHighHtml(url: string): Promise<string> {
    return ofetch<string>(url, {
        headers: REQUEST_HEADERS,
    });
}

export function extractWorkUrls(html: string, limit: number): string[] {
    const $ = load(html);
    const seen = new Set<string>();
    const workUrls: string[] = [];

    $('a[href*="/all/"]').each((_, el) => {
        if (workUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.naturalhigh\.co\.jp\/all\/[\w-]+\/?$/.test(url)) {
            return;
        }
        const normalized = url.endsWith('/') ? url : `${url}/`;
        if (seen.has(normalized)) {
            return;
        }
        seen.add(normalized);
        workUrls.push(normalized);
    });

    return workUrls;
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

export async function fetchWorkDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`naturalhigh:work:${link}`, async () => {
        const html = await fetchNaturalHighHtml(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const uploadImages = [
            ...new Set(
                $('a[href*="wp-content/uploads"]')
                    .toArray()
                    .map((el) => $(el).attr('href'))
                    .filter((href): href is string => typeof href === 'string' && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(href))
            ),
        ];

        const coverUrl = uploadImages[0] || $('meta[property="og:image"]').attr('content')?.trim();
        const sampleImages = uploadImages.filter((url) => url !== coverUrl);

        let pubDateStr: string | undefined;
        let director: string | undefined;
        const categories: string[] = [];

        $('tr, dl, li, p').each((_, el) => {
            const text = $(el).text().replaceAll(/\s+/g, ' ').trim();
            if (!pubDateStr && (text.startsWith('発売日') || text.startsWith('配信開始日'))) {
                const match = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(text);
                if (match) {
                    pubDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
                }
            }
            if (!director && text.startsWith('監督')) {
                const name = text.replace(/^監督\s*/, '').trim();
                if (name && name.length < 40) {
                    director = name;
                }
            }
            if (!text.startsWith('ジャンル')) {
                return;
            }
            const rawTags = text
                .replace(/^ジャンル\s*/, '')
                .split('/')
                .map((tag) => tag.trim())
                .filter(Boolean);
            categories.push(...rawTags);
        });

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

        if (pubDateStr) {
            item.pubDate = parseDate(pubDateStr);
        }
        if (director) {
            item.author = director;
        }
        const uniqueCategories = [...new Set(categories)];
        if (uniqueCategories.length > 0) {
            item.category = uniqueCategories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch NATURAL HIGH work: ${link}`);
    }

    return cached;
}

export function buildWorkItems(workUrls: string[]): Promise<DataItem[]> {
    return pMap(workUrls, (workUrl) => fetchWorkDetail(workUrl), { concurrency: 5 });
}
