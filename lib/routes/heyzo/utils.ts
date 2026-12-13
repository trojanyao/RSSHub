import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.heyzo.com';

const REQUEST_HEADERS = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
};

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export function fetchHeyzoHtml(url: string): Promise<string> {
    return ofetch<string>(url, {
        headers: REQUEST_HEADERS,
    });
}

export function extractMovieIds(html: string, limit: number): { pageTitle: string; movieIds: string[] } {
    const $ = load(html);
    const pageTitle = $('title').text().trim();
    const seen = new Set<string>();
    const movieIds: string[] = [];

    $('a[href^="/movie/"]').each((_, el) => {
        if (movieIds.length >= limit) {
            return;
        }
        const href = $(el).attr('href');
        const match = href ? /^\/movie\/(\d+)$/.exec(href) : null;
        if (!match?.[1] || seen.has(match[1])) {
            return;
        }
        seen.add(match[1]);
        movieIds.push(match[1]);
    });

    return { pageTitle, movieIds };
}

function unwrapNextImage(src: string): string {
    try {
        const parsed = new URL(src, SITE_URL);
        const unwrapped = parsed.searchParams.get('url');
        if (unwrapped) {
            return unwrapped.startsWith('http') ? unwrapped : new URL(unwrapped, SITE_URL).href;
        }
        return parsed.href;
    } catch {
        return src;
    }
}

function renderImageTable(urls: string[], columns: number): string {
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

export async function fetchMovieDetail(movieId: string): Promise<DataItem> {
    const link = `${SITE_URL}/movie/${movieId}`;

    const cached = await cache.tryGet(`heyzo:movie:${movieId}`, async () => {
        const html = await fetchHeyzoHtml(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || `HEYZO ${movieId}`;
        const coverUrl = $('meta[property="og:image"]').attr('content')?.trim();
        const desc = $('meta[name="description"]').attr('content')?.trim();

        let pubDateStr: string | undefined;
        $('span').each((_, el) => {
            const label = $(el).text().trim();
            if (pubDateStr || !['配信日', '配信期間', '公開日'].includes(label)) {
                return;
            }
            const text = $(el).parent().text();
            const match = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(text);
            if (match) {
                pubDateStr = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
            }
        });

        const seenAuthors = new Set<string>();
        const authors: Array<{ name: string; url: string }> = [];
        $('a[href^="/listpages/actor_"]').each((_, el) => {
            const $el = $(el);
            const name = $el.text().trim();
            const href = $el.attr('href');
            if (!name || !href || seenAuthors.has(name)) {
                return;
            }
            seenAuthors.add(name);
            authors.push({ name, url: `${SITE_URL}${href}` });
        });

        const categories = [
            ...new Set(
                $('[class*="Movie_tags"] a, [class*="Movie_item"] a[href^="/listpages/category_"], [class*="Movie_item"] a[href^="/listpages/keyword_"]')
                    .toArray()
                    .map((el) => $(el).text().trim())
                    .filter(Boolean)
            ),
        ];

        const captures: string[] = [];
        const galleryThumbs: string[] = [];
        const seenImgs = new Set<string>();
        if (coverUrl) {
            seenImgs.add(coverUrl);
        }

        $('img').each((_, el) => {
            const src = $(el).attr('src');
            if (!src) {
                return;
            }
            const url = unwrapNextImage(src);
            if (!url.includes(`/${movieId}/`) || seenImgs.has(url)) {
                return;
            }
            seenImgs.add(url);
            if (url.includes('/gallery/')) {
                galleryThumbs.push(url);
            } else if (url.includes('/images/capture')) {
                captures.push(url);
            }
        });

        const descriptionParts: string[] = [];
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (desc) {
            descriptionParts.push(`<p>${desc.replaceAll('\n', '<br />')}</p>`);
        }
        if (captures.length > 0) {
            descriptionParts.push(renderImageTable(captures, 5));
        }
        if (galleryThumbs.length > 0) {
            descriptionParts.push(renderImageTable(galleryThumbs, 6));
        }

        const item: DataItem = {
            title,
            link,
            guid: `heyzo:movie:${movieId}`,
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
        throw new Error(`Failed to fetch HEYZO movie: ${movieId}`);
    }

    return cached;
}

export function buildMovieItems(movieIds: string[]): Promise<DataItem[]> {
    return pMap(movieIds, (movieId) => fetchMovieDetail(movieId), { concurrency: 5 });
}
