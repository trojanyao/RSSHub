import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.pacopacomama.com';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

interface ActressInfo {
    NameJa?: string;
    NameEn?: string;
}

interface SampleFile {
    FileName?: string;
    FileSize?: number;
    URL?: string;
}

interface GalleryRow {
    Img?: string;
}

interface GalleryResponse {
    Rows?: GalleryRow[];
}

interface PacopacomamaMovie {
    MovieID: string;
    Title: string;
    Release?: string;
    Duration?: number;
    Actor?: string;
    ActressesJa?: string[];
    ActressesList?: Record<string, ActressInfo | undefined>;
    Series?: string | null;
    ThumbUltra?: string;
    ThumbHigh?: string;
    ThumbMed?: string;
    MovieThumb?: string;
    UCNAME?: string[];
    Gallery?: boolean;
    SampleFiles?: SampleFile[];
}

interface PacopacomamaListResponse {
    Rows?: PacopacomamaMovie[];
}

function formatDuration(seconds?: number): string | undefined {
    if (!seconds || seconds <= 0) {
        return undefined;
    }
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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

function extractAuthors(movie: PacopacomamaMovie): Array<{ name: string; url?: string }> {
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
            .filter((author): author is { name: string; url: string } => Boolean(author));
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

    return [];
}

function pickSampleVideoUrl(sampleFiles?: SampleFile[]): string | undefined {
    const valid = (sampleFiles ?? []).filter((f): f is SampleFile & { URL: string } => Boolean(f.URL && f.URL.endsWith('.mp4')));
    if (valid.length === 0) {
        return undefined;
    }
    return valid.toSorted((a, b) => (b.FileSize ?? 0) - (a.FileSize ?? 0))[0]?.URL;
}

async function getGalleryImages(movieId: string): Promise<string[]> {
    const images = await cache.tryGet(`pacopacomama:gallery:${movieId}`, async () => {
        try {
            const data = await ofetch<GalleryResponse>(`${SITE_URL}/dyn/dla/json/movie_gallery/${movieId}.json`);
            return (data.Rows ?? []).filter((row) => row.Img).map((row) => `${SITE_URL}/dyn/dla/images/${row.Img}`);
        } catch {
            return [];
        }
    });
    return images ?? [];
}

function formatMovieItem(movie: PacopacomamaMovie, galleryImages: string[]): DataItem {
    const link = `${SITE_URL}/movies/${movie.MovieID}/`;
    const coverUrl = movie.ThumbUltra || movie.ThumbHigh || movie.ThumbMed || movie.MovieThumb || undefined;
    const authors = extractAuthors(movie);
    const durationText = formatDuration(movie.Duration);

    const infoRows: string[] = [];
    if (authors.length > 0) {
        const actorHtml = authors.map((a) => (a.url ? `<a href="${a.url}">${a.name}</a>` : a.name)).join(' ');
        infoRows.push(`<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">出演</td><td>&nbsp;&nbsp;&nbsp;</td><td>${actorHtml}</td></tr>`);
    }
    if (movie.Release) {
        infoRows.push(`<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">配信日</td><td>&nbsp;&nbsp;&nbsp;</td><td>${movie.Release.replaceAll('-', '/')}</td></tr>`);
    }
    if (durationText) {
        infoRows.push(`<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">再生時間</td><td>&nbsp;&nbsp;&nbsp;</td><td>${durationText}</td></tr>`);
    }
    infoRows.push(`<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">品番</td><td>&nbsp;&nbsp;&nbsp;</td><td>${movie.MovieID}</td></tr>`);

    const descriptionParts: string[] = [];
    if (infoRows.length > 0) {
        descriptionParts.push(`<table><tbody>${infoRows.join('')}</tbody></table>`);
    }
    if (coverUrl) {
        descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
    }
    const sampleImages = galleryImages.filter((url) => url !== coverUrl);
    if (sampleImages.length > 0) {
        descriptionParts.push(renderTwoColumnGrid(sampleImages));
    } else {
        const sampleVideoUrl = pickSampleVideoUrl(movie.SampleFiles);
        if (sampleVideoUrl) {
            const posterAttr = coverUrl ? ` poster="${coverUrl}"` : '';
            descriptionParts.push(`<p><video controls preload="none"${posterAttr} src="${sampleVideoUrl}"></video></p>`);
        }
    }

    const categories = [...new Set([...(movie.Series ? [movie.Series] : []), ...(movie.UCNAME?.filter(Boolean) ?? [])])];

    const item: DataItem = {
        title: movie.Title || movie.MovieID,
        link,
        guid: `pacopacomama:movie:${movie.MovieID}`,
        description: descriptionParts.join(''),
    };

    if (movie.Release) {
        item.pubDate = timezone(parseDate(movie.Release, 'YYYY-MM-DD'), +9);
    }
    if (authors.length > 0) {
        item.author = authors;
    }
    if (categories.length > 0) {
        item.category = categories;
    }

    return item;
}

export const route: Route = {
    path: ['/movies', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pacopacomama/movies',
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        supportRadar: true,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.pacopacomama.com/', 'www.pacopacomama.com/list'],
            target: '/movies',
        },
        {
            source: ['en.pacopacomama.com/', 'en.pacopacomama.com/list'],
            target: '/movies',
        },
    ],
    name: 'Latest Movies',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const data = await ofetch<PacopacomamaListResponse>(`${SITE_URL}/dyn/phpauto/movie_lists/list_newest_0.json`);
        const movies = (data.Rows ?? []).slice(0, limit);
        const items = await pMap(
            movies,
            async (movie) => {
                const galleryImages = movie.Gallery ? await getGalleryImages(movie.MovieID) : [];
                return formatMovieItem(movie, galleryImages);
            },
            { concurrency: 5 }
        );

        return {
            title: 'パコパコママ - 新着動画',
            link: `${SITE_URL}/list/`,
            language: 'ja',
            item: items,
        };
    },
};
