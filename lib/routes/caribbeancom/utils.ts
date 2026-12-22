import { load } from 'cheerio';
import type { Context } from 'hono';
import iconv from 'iconv-lite';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.caribbeancom.com';

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export async function fetchEucJpHtml(url: string): Promise<string> {
    const buffer = await ofetch(url, { responseType: 'arrayBuffer' });
    return iconv.decode(Buffer.from(buffer), 'euc-jp');
}

export interface MovieEntry {
    movieId: string;
    releaseDate?: string;
}

export function extractMovieEntries(html: string, limit: number): { pageTitle: string; movies: MovieEntry[] } {
    const $ = load(html);
    const pageTitle = $('title').text().trim();
    const seen = new Set<string>();
    const movies: MovieEntry[] = [];

    $('.entry').each((_, el) => {
        if (movies.length >= limit) {
            return;
        }
        const $entry = $(el);
        const href = $entry.find('a[href^="/moviepages/"]').first().attr('href');
        const match = href ? /^\/moviepages\/([\w-]+)\/index\.html/.exec(href) : null;
        if (!match?.[1] || seen.has(match[1])) {
            return;
        }
        const dateText = $entry
            .find('.entry-meta .meta-data')
            .toArray()
            .map((meta) => $(meta).text().trim())
            .find((text) => /^\d{4}[-/]\d{2}[-/]\d{2}$/.test(text));
        seen.add(match[1]);
        movies.push({
            movieId: match[1],
            releaseDate: dateText,
        });
    });

    if (movies.length === 0) {
        $('a[href^="/moviepages/"]').each((_, el) => {
            if (movies.length >= limit) {
                return;
            }
            const href = $(el).attr('href');
            const match = href ? /^\/moviepages\/([\w-]+)\/index\.html/.exec(href) : null;
            if (!match?.[1] || seen.has(match[1])) {
                return;
            }
            seen.add(match[1]);
            movies.push({ movieId: match[1] });
        });
    }

    return { pageTitle, movies };
}

function toAbsoluteUrl(path: string): string {
    if (path.startsWith('http://') || path.startsWith('https://')) {
        return path;
    }
    return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

export async function fetchMovieDetail(movieId: string, releaseDate?: string): Promise<DataItem> {
    const link = `${SITE_URL}/moviepages/${movieId}/index.html`;

    const cached = await cache.tryGet(`caribbeancom:movie:${movieId}`, async () => {
        const html = await fetchEucJpHtml(link);
        const $ = load(html);

        const title = $('h1').first().text().trim() || movieId;
        const desc = $('[itemprop="description"]').first().text().trim();
        const dateText = $('[itemprop="uploadDate"]').first().text().trim() || $('[itemprop="uploadDate"]').first().attr('content')?.trim() || releaseDate;

        const authors = $('.movie-spec a[href^="/search_act/"], .movie-info a[href^="/search_act/"]')
            .toArray()
            .map((el) => {
                const $el = $(el);
                const name = $el.text().trim();
                const href = $el.attr('href');
                if (!name) {
                    return;
                }
                return {
                    name,
                    url: href ? toAbsoluteUrl(href) : undefined,
                };
            })
            .filter((author): author is { name: string; url: string | undefined } => author !== undefined);

        const categories = [
            ...new Set(
                $('.movie-spec a[href^="/listpages/"], .movie-info a[href^="/listpages/"]')
                    .toArray()
                    .map((el) => $(el).text().trim())
                    .filter(Boolean)
            ),
        ];

        const largeImages: string[] = [];
        const thumbImages: string[] = [];
        const seenImages = new Set<string>();

        for (const el of $('a[href*="/images/l/"]').toArray()) {
            const $el = $(el);
            const href = $el.attr('href');
            const thumbSrc = $el.find('img').attr('src');

            if (href && !href.startsWith('/member/')) {
                const url = toAbsoluteUrl(href);
                if (!seenImages.has(url)) {
                    seenImages.add(url);
                    largeImages.push(url);
                }
            } else if (thumbSrc) {
                const url = toAbsoluteUrl(thumbSrc);
                if (!seenImages.has(url)) {
                    seenImages.add(url);
                    thumbImages.push(url);
                }
            }
        }

        const coverUrl = `${SITE_URL}/moviepages/${movieId}/images/l_l.jpg`;
        const descriptionParts: string[] = [`<p><img src="${coverUrl}" /></p>`];
        if (desc) {
            descriptionParts.push(`<p>${desc.replaceAll('\n', '<br />')}</p>`);
        }
        for (const imgUrl of largeImages) {
            descriptionParts.push(`<p><img src="${imgUrl}" /></p>`);
        }
        if (thumbImages.length > 0) {
            const columns = 6;
            const rows: string[] = [];
            for (let i = 0; i < thumbImages.length; i += columns) {
                const cells = thumbImages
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
            guid: `caribbeancom:movie:${movieId}`,
            description: descriptionParts.join(''),
        };

        if (dateText) {
            item.pubDate = parseDate(dateText.replaceAll('/', '-'));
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
        throw new Error(`Failed to fetch Caribbeancom movie: ${movieId}`);
    }

    if (!cached.pubDate && releaseDate) {
        return {
            ...cached,
            pubDate: parseDate(releaseDate.replaceAll('/', '-')),
        };
    }

    return cached;
}

export function buildMovieItems(movies: MovieEntry[]): Promise<DataItem[]> {
    return pMap(movies, (movie) => fetchMovieDetail(movie.movieId, movie.releaseDate), { concurrency: 5 });
}
