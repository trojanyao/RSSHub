import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.nagae-style.com';

export function extractWorkUrls(html: string, limit: number): string[] {
    const $ = load(html);
    const seen = new Set<string>();
    const workUrls: string[] = [];

    $('a[href*="/works/"]').each((_, el) => {
        if (workUrls.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        if (!href) {
            return;
        }
        const url = href.startsWith('http') ? href : new URL(href, SITE_URL).href;
        if (!/^https:\/\/www\.nagae-style\.com\/works\/\d+\/?$/.test(url)) {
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
    const cached = await cache.tryGet(`nagae-style:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h2').first().text().trim() || $('title').text().split('｜', 1)[0]?.trim() || link;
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
        let actressName: string | undefined;
        const categories: string[] = [];

        $('tr, dl, li, p').each((_, el) => {
            const text = $(el).text().replaceAll(/\s+/g, ' ').trim();
            if (!actressName && text.startsWith('出演女優')) {
                const name = text.replace(/^出演女優\s*/, '').trim();
                if (name && name.length < 60) {
                    actressName = name;
                }
            }
            if (!pubDateStr && (text.startsWith('セル発売日') || text.startsWith('発売日') || text.startsWith('レンタル開始日'))) {
                const match = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(text);
                if (match) {
                    pubDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
                }
            }
            if (!text.startsWith('ジャンル')) {
                return;
            }
            const rawTags = text
                .replace(/^ジャンル\s*/, '')
                .split(/[／/]/)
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
        if (actressName) {
            item.author = actressName;
        }
        const uniqueCategories = [...new Set(categories)];
        if (uniqueCategories.length > 0) {
            item.category = uniqueCategories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch Nagae Style work: ${link}`);
    }

    return cached;
}

export function buildWorkItems(workUrls: string[]): Promise<DataItem[]> {
    return pMap(workUrls, (workUrl) => fetchWorkDetail(workUrl), { concurrency: 5 });
}
