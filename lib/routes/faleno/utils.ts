import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

export const SITE_URL = 'https://faleno.jp/top';

export function extractWorkUrls(html: string, limit: number): { pageTitle: string; workUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('h1').first().text().trim() || $('title').text().split('|', 1)[0]?.trim() || '作品一覧';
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
        const url = href.startsWith('http') ? href : new URL(href, `${SITE_URL}/`).href;
        if (!/^https:\/\/faleno\.jp\/top\/works\/[\w-]+\/?$/.test(url)) {
            return;
        }
        const normalized = url.endsWith('/') ? url : `${url}/`;
        if (seen.has(normalized)) {
            return;
        }
        seen.add(normalized);
        workUrls.push(normalized);
    });

    return { pageTitle, workUrls };
}

function cleanImageUrl(url: string): string {
    try {
        const parsed = new URL(url);
        parsed.searchParams.delete('output-quality');
        return parsed.href;
    } catch {
        return url;
    }
}

export async function fetchWorkDetail(link: string): Promise<DataItem> {
    const cached = await cache.tryGet(`faleno:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const rawCover = $('.box_works01_img img, .works_img img').first().attr('src');
        const coverUrl = rawCover ? cleanImageUrl(rawCover) : undefined;

        const galleryUrls = [
            ...new Set(
                $('.box_works01_ga a')
                    .toArray()
                    .map((el) => $(el).attr('href'))
                    .filter((href): href is string => typeof href === 'string' && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(href))
                    .map((href) => cleanImageUrl(href))
            ),
        ];

        let streamDateStr: string | undefined;
        let releaseDateStr: string | undefined;
        let actressName: string | undefined;

        $('.box_works01_list li').each((_, el) => {
            const $el = $(el);
            const label = $el.find('span').first().text().trim();
            const value = $el.find('p').first().text().replaceAll(/\s+/g, ' ').trim();
            if (!label || !value) {
                return;
            }
            if (!actressName && label.startsWith('出演女優')) {
                actressName = value;
            } else if (!streamDateStr && (label.startsWith('配信開始日') || label.startsWith('配信日'))) {
                const match = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(value);
                if (match) {
                    streamDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
                }
            } else if (!releaseDateStr && label.startsWith('発売日')) {
                const match = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(value);
                if (match) {
                    releaseDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
                }
            }
        });

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        const sampleImages = galleryUrls.filter((imgUrl) => imgUrl !== coverUrl);
        if (sampleImages.length > 0) {
            const columns = 2;
            const rows: string[] = [];
            for (let i = 0; i < sampleImages.length; i += columns) {
                const cells = sampleImages
                    .slice(i, i + columns)
                    .map((imgUrl) => `<td align="center" valign="middle" style="text-align:center;vertical-align:middle;"><img src="${imgUrl}" /></td>`)
                    .join('');
                rows.push(`<tr>${cells}</tr>`);
            }
            descriptionParts.push(`<table><tbody>${rows.join('')}</tbody></table>`);
        }

        const item: DataItem = {
            title,
            link,
            description: descriptionParts.join(''),
        };

        const pubDateStr = streamDateStr || releaseDateStr;
        if (pubDateStr) {
            item.pubDate = timezone(parseDate(pubDateStr, 'YYYY-MM-DD'), +9);
        }
        if (actressName) {
            item.author = actressName;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch FALENO work: ${link}`);
    }

    return cached;
}

export function buildWorkItems(workUrls: string[]): Promise<DataItem[]> {
    return pMap(workUrls, (workUrl) => fetchWorkDetail(workUrl), { concurrency: 5 });
}
