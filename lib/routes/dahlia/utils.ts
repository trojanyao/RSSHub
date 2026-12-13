import { load } from 'cheerio';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://dahlia-av.jp';

export function extractWorkUrls(html: string, limit: number): { pageTitle: string; workUrls: string[] } {
    const $ = load(html);
    const pageTitle = $('h1').first().text().trim() || $('title').text().trim();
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
        if (!/^https:\/\/dahlia-av\.jp\/works\/[\w-]+\/?$/.test(url)) {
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
    const cached = await cache.tryGet(`dahlia:work:${link}`, async () => {
        const html = await ofetch<string>(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || link;
        const rawCover = $('.box_works01_img img, .works_img img, .pop_sample img').first().attr('src');
        const coverUrl = rawCover ? cleanImageUrl(rawCover) : undefined;

        const galleryUrls = [
            ...new Set(
                $('.box_works01_ga a')
                    .toArray()
                    .map((el) => $(el).attr('href'))
                    .filter((href): href is string => typeof href === 'string' && /\.(?:jpe?g|png|webp)(?:\?|$)/i.test(href))
                    .map((href) => cleanImageUrl(href))
            ),
        ].toReversed();

        let pubDateStr: string | undefined;
        let actressName: string | undefined;

        $('.box_works01_list li, tr, dl').each((_, el) => {
            const text = $(el).text().replaceAll(/\s+/g, ' ').trim();
            if (!actressName && text.startsWith('出演女優')) {
                const name = text.replace(/^出演女優\s*/, '').trim();
                if (name) {
                    actressName = name;
                }
            }
            if (pubDateStr || (!text.startsWith('配信開始日') && !text.startsWith('発売日'))) {
                return;
            }
            const match = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(text);
            if (match) {
                pubDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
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

        if (pubDateStr) {
            item.pubDate = parseDate(pubDateStr);
        }
        if (actressName) {
            item.author = actressName;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch DAHLIA work: ${link}`);
    }

    return cached;
}

export function buildWorkItems(workUrls: string[]): Promise<DataItem[]> {
    return pMap(workUrls, (workUrl) => fetchWorkDetail(workUrl), { concurrency: 5 });
}
