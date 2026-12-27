import type { Context } from 'hono';
import pMap from 'p-map';
import { ProxyAgent, WebSocket } from 'undici';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import proxy from '@/utils/proxy';
import timezone from '@/utils/timezone';

export const SITE_URL = 'https://www.pacopacomama.com';
const WS_BASE_URL = 'wss://ws.pacopacomama.com/msjs/001';
const WS_ORIGIN = SITE_URL;

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export interface ActressInfo {
    NameJa?: string;
    NameEn?: string;
}

export interface SampleFile {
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

export interface PacopacomamaMovie {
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

export interface PacopacomamaListResponse {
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

export function formatMovieItem(movie: PacopacomamaMovie, galleryImages: string[]): DataItem {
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

export function buildMovieItems(movies: PacopacomamaMovie[]): Promise<DataItem[]> {
    return pMap(
        movies,
        async (movie) => {
            const galleryImages = movie.Gallery ? await getGalleryImages(movie.MovieID) : [];
            return formatMovieItem(movie, galleryImages);
        },
        { concurrency: 5 }
    );
}

interface SockJsMessage {
    Reply?: boolean;
    RequestID?: number;
    Data?: {
        Rows?: PacopacomamaMovie[];
    };
}

export function fetchFtsMovies(keyword: string, limit: number): Promise<PacopacomamaMovie[]> {
    const sid = `rsshub${Math.random().toString(36).slice(2, 10)}`;
    const wsUrl = `${WS_BASE_URL}/${sid}/websocket`;
    const envProxyUrl = process.env.https_proxy || process.env.http_proxy;
    const dispatcher = proxy.dispatcher ?? (envProxyUrl ? new ProxyAgent(envProxyUrl) : undefined);

    return new Promise((resolve, reject) => {
        let settled = false;
        const ws = new WebSocket(wsUrl, {
            headers: {
                Origin: WS_ORIGIN,
            },
            ...(dispatcher ? { dispatcher } : {}),
        });

        const finish = (callback: () => void) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            try {
                ws.close();
            } catch {
                // ignore close errors
            }
            callback();
        };

        const timer = setTimeout(() => {
            finish(() => reject(new Error(`Timed out searching Pacopacomama for "${keyword}"`)));
        }, 15_000);

        ws.addEventListener('message', (event) => {
            const raw = String(event.data);
            if (raw === 'o') {
                const payload = JSON.stringify({
                    AppID: 1,
                    MsgID: 100,
                    Data: {
                        Offset: 0,
                        Limit: limit,
                        Keywords: keyword,
                        GetPPV: false,
                    },
                    RequestID: 1,
                    PageID: 1,
                });
                ws.send(JSON.stringify([payload]));
                return;
            }
            if (!raw.startsWith('a')) {
                return;
            }
            try {
                const entries = JSON.parse(raw.slice(1)) as Array<string | SockJsMessage>;
                for (const entry of entries) {
                    const msg = typeof entry === 'string' ? (JSON.parse(entry) as SockJsMessage) : entry;
                    if (msg.Reply && msg.RequestID === 1) {
                        const rows = msg.Data?.Rows ?? [];
                        finish(() => resolve(rows));
                        return;
                    }
                }
            } catch (error) {
                finish(() => reject(error instanceof Error ? error : new Error(String(error))));
            }
        });

        ws.addEventListener('error', () => {
            finish(() => reject(new Error(`WebSocket error while searching Pacopacomama for "${keyword}"`)));
        });

        ws.addEventListener('close', () => {
            if (!settled) {
                finish(() => reject(new Error(`WebSocket closed before receiving Pacopacomama search results for "${keyword}"`)));
            }
        });
    });
}
