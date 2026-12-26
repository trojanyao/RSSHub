import type { Context } from 'hono';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const SITE_URL = 'https://www.muramura.tv';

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

interface MuraMuraMovie {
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
    SampleFiles?: SampleFile[];
}

interface MuraMuraListResponse {
    Rows?: MuraMuraMovie[];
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

function extractAuthors(movie: MuraMuraMovie): Array<{ name: string; url?: string }> {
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

function pickSampleVideo(sampleFiles?: SampleFile[]): { url: string; length?: number } | undefined {
    const valid = (sampleFiles ?? []).filter((f): f is SampleFile & { URL: string } => Boolean(f.URL && f.URL.endsWith('.mp4')));
    if (valid.length === 0) {
        return undefined;
    }
    const best = valid.toSorted((a, b) => (b.FileSize ?? 0) - (a.FileSize ?? 0))[0];
    return {
        url: best.URL,
        length: best.FileSize,
    };
}

function formatMovieItem(movie: MuraMuraMovie): DataItem {
    const link = `${SITE_URL}/movies/${movie.MovieID}/`;
    const coverUrl = movie.ThumbUltra || movie.ThumbHigh || movie.ThumbMed || movie.MovieThumb || undefined;
    const sampleVideo = pickSampleVideo(movie.SampleFiles);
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
    if (sampleVideo) {
        const posterAttr = coverUrl ? ` poster="${coverUrl}"` : '';
        descriptionParts.push(`<p><video controls preload="none"${posterAttr} src="${sampleVideo.url}"></video></p>`);
    }

    const categories = [...new Set([...(movie.Series ? [movie.Series] : []), ...(movie.UCNAME?.filter(Boolean) ?? [])])];

    const item: DataItem = {
        title: movie.Title || movie.MovieID,
        link,
        guid: `muramura:movie:${movie.MovieID}`,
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
    example: '/muramura/movies',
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
            source: ['www.muramura.tv/', 'www.muramura.tv/list'],
            target: '/movies',
        },
        {
            source: ['en.muramura.tv/', 'en.muramura.tv/list'],
            target: '/movies',
        },
    ],
    name: 'Latest Movies',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const limit = getRouteLimit(ctx, 20);
        const data = await ofetch<MuraMuraListResponse>(`${SITE_URL}/dyn/phpauto/movie_lists/list_newest_0.json`);
        const items = (data.Rows ?? []).slice(0, limit).map((movie) => formatMovieItem(movie));

        return {
            title: 'ムラムラってくる素人 - 新着動画',
            link: `${SITE_URL}/list/`,
            language: 'ja',
            item: items,
        };
    },
};
