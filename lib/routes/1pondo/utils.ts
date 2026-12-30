import type { Context } from 'hono';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.1pondo.tv';

interface ActressInfo {
    NameJa?: string;
    NameEn?: string;
}

interface GalleryRow {
    Img?: string;
    Protected?: boolean;
}

interface GalleryResponse {
    MovieID?: string;
    Rows?: GalleryRow[];
}

export interface OnePondoMovie {
    MovieID: string;
    Title: string;
    TitleEn?: string;
    Desc?: string;
    Release?: string;
    Actor?: string;
    ActorID?: number[];
    ActressesJa?: string[];
    ActressesList?: Record<string, ActressInfo | undefined>;
    Series?: string;
    SeriesID?: number;
    ThumbUltra?: string;
    ThumbHigh?: string;
    ThumbMed?: string;
    MovieThumb?: string;
    UCNAME?: string[];
    Gallery?: boolean;
}

export interface OnePondoListResponse {
    TotalRows?: number;
    SplitSize?: number;
    Rows?: OnePondoMovie[];
}

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

function pickCoverUrl(movie: OnePondoMovie): string | undefined {
    return movie.ThumbUltra || movie.ThumbHigh || movie.ThumbMed || movie.MovieThumb || undefined;
}

async function getGalleryImages(movieId: string): Promise<string[]> {
    const images = await cache.tryGet(`1pondo:gallery:${movieId}`, async () => {
        try {
            const data = await ofetch<GalleryResponse>(`${SITE_URL}/dyn/dla/json/movie_gallery/${movieId}.json`);
            return (data.Rows ?? []).filter((row) => row.Img).map((row) => `${SITE_URL}/dyn/dla/images/${row.Img}`);
        } catch {
            return [];
        }
    });

    return images ?? [];
}

function extractAuthors(movie: OnePondoMovie): Array<{ name: string; url?: string }> | undefined {
    if (movie.ActressesList && Object.keys(movie.ActressesList).length > 0) {
        const authors = Object.entries(movie.ActressesList)
            .map(([id, info]) => {
                const name = info?.NameJa || info?.NameEn;
                if (!name) {
                    return;
                }
                return {
                    name,
                    url: `${SITE_URL}/list/?a=${id}`,
                };
            })
            .filter(Boolean);

        if (authors.length > 0) {
            return authors;
        }
    }

    if (movie.ActressesJa && movie.ActressesJa.length > 0) {
        return movie.ActressesJa.filter(Boolean).map((name) => ({ name }));
    }

    if (movie.Actor) {
        return [{ name: movie.Actor }];
    }

    return undefined;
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

export function formatMovieItem(movie: OnePondoMovie, galleryImages: string[] = []): DataItem {
    const coverUrl = pickCoverUrl(movie);

    const descriptionParts: string[] = [];
    if (coverUrl) {
        descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
    }
    if (movie.Desc?.trim()) {
        descriptionParts.push(`<p>${movie.Desc.trim().replaceAll('\n', '<br />')}</p>`);
    }
    const sampleImages = galleryImages.filter((url) => url !== coverUrl);
    if (sampleImages.length > 0) {
        descriptionParts.push(renderTwoColumnGrid(sampleImages));
    }

    const authors = extractAuthors(movie);
    const categories = [...new Set([...(movie.Series ? [movie.Series] : []), ...(movie.UCNAME?.filter(Boolean) ?? [])])];

    const item: DataItem = {
        title: movie.Title,
        link: `${SITE_URL}/movies/${movie.MovieID}/`,
        guid: `1pondo:movie:${movie.MovieID}`,
        description: descriptionParts.join(''),
    };

    if (movie.Release) {
        item.pubDate = parseDate(movie.Release);
    }
    if (authors && authors.length > 0) {
        item.author = authors;
    }
    if (categories.length > 0) {
        item.category = categories;
    }

    return item;
}

export function buildMovieItems(movies: OnePondoMovie[]): Promise<DataItem[]> {
    return pMap(
        movies,
        async (movie) => {
            const galleryImages = movie.Gallery === false ? [] : await getGalleryImages(movie.MovieID);
            return formatMovieItem(movie, galleryImages);
        },
        { concurrency: 5 }
    );
}
