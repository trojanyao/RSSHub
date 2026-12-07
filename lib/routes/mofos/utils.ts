import type { Context } from 'hono';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://www.mofos.com';
const API_BASE = 'https://site-api.project1service.com';

interface ImageVariant {
    width?: number;
    height?: number;
    url?: string;
    urls?: {
        default?: string;
    };
}

type ImageSizes = Record<string, ImageVariant | undefined>;

interface VideoFile {
    format?: string;
    sizeBytes?: number;
    urls?: {
        view?: string;
    };
}

export interface MofosActor {
    id: number;
    name: string;
    bio?: string;
}

export interface MofosCollection {
    id: number;
    name: string;
    shortName?: string;
    description?: string;
}

export interface MofosTag {
    id: number;
    name: string;
    isVisible?: boolean;
}

export interface MofosRelease {
    id: number;
    title: string;
    description?: string;
    dateReleased?: string;
    actors?: MofosActor[];
    collections?: MofosCollection[];
    tags?: MofosTag[];
    images?: Record<string, Record<string, ImageSizes> | undefined>;
    videos?: {
        mediabook?: {
            length?: number;
            files?: Record<string, VideoFile | undefined>;
        };
    };
}

export interface ApiListResponse<T> {
    meta?: {
        count?: number;
        total?: number;
    };
    result: T[];
}

export interface ApiItemResponse<T> {
    result: T;
}

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export function slugify(text: string): string {
    return text
        .toLowerCase()
        .replaceAll(/['’`]/g, '')
        .replaceAll(/[^a-z0-9]+/g, '-')
        .replaceAll(/^-+|-+$/g, '');
}

export function normalizeKey(text: string): string {
    return slugify(text).replaceAll('-', '');
}

export async function getInstanceToken(): Promise<string> {
    const token = await cache.tryGet(
        'mofos:instance_token',
        async () => {
            const response = await ofetch.raw(SITE_URL, { method: 'HEAD' });
            const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [response.headers.get('set-cookie') ?? ''];

            for (const cookie of cookies) {
                const match = cookie.match(/(?:^|;\s*)instance_token=([^;]+)/);
                if (match?.[1]) {
                    return match[1];
                }
            }

            throw new Error('Failed to obtain Mofos instance_token from response headers');
        },
        3600,
        false
    );

    if (!token) {
        throw new Error('Failed to obtain Mofos instance_token');
    }

    return token;
}

export async function apiFetch<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const token = await getInstanceToken();
    return ofetch<T>(`${API_BASE}${path}`, {
        headers: {
            instance: token,
        },
        query,
    });
}

export async function getCollections(): Promise<MofosCollection[]> {
    const collections = await cache.tryGet(
        'mofos:collections',
        async () => {
            const data = await apiFetch<ApiListResponse<MofosCollection>>('/v1/collections', {
                limit: 100,
            });
            return data.result ?? [];
        },
        3600,
        false
    );

    return collections ?? [];
}

function pickImageUrl(release: MofosRelease): string | undefined {
    const imageGroups = ['poster', 'card_main_rect', 'sfw_poster'] as const;
    const sizePriority = ['xl', 'lg', 'md', 'sm', 'xs'] as const;

    for (const group of imageGroups) {
        const firstSet = release.images?.[group]?.['0'];
        if (!firstSet) {
            continue;
        }
        for (const size of sizePriority) {
            const variant = firstSet[size];
            const url = variant?.urls?.default ?? variant?.url;
            if (url) {
                return url;
            }
        }
    }

    return undefined;
}

function pickPreviewVideo(release: MofosRelease): { url: string; sizeBytes?: number } | undefined {
    const files = release.videos?.mediabook?.files;
    if (!files) {
        return undefined;
    }

    const formatPriority = ['720p', '480p', '320p'] as const;
    for (const format of formatPriority) {
        const file = files[format];
        if (file?.urls?.view) {
            return {
                url: file.urls.view,
                sizeBytes: file.sizeBytes,
            };
        }
    }

    for (const file of Object.values(files)) {
        if (file?.urls?.view) {
            return {
                url: file.urls.view,
                sizeBytes: file.sizeBytes,
            };
        }
    }

    return undefined;
}

export function formatReleaseItem(release: MofosRelease): DataItem {
    const slug = slugify(release.title);
    const link = slug ? `${SITE_URL}/scene/${release.id}/${slug}` : `${SITE_URL}/scene/${release.id}`;
    const posterUrl = pickImageUrl(release);
    const previewVideo = pickPreviewVideo(release);

    const descriptionParts: string[] = [];
    if (posterUrl) {
        descriptionParts.push(`<p><img src="${posterUrl}" /></p>`);
    }
    if (previewVideo) {
        const posterAttr = posterUrl ? ` poster="${posterUrl}"` : '';
        descriptionParts.push(`<p><video controls preload="none"${posterAttr}><source src="${previewVideo.url}" type="video/mp4" /></video></p>`);
    }

    if (release.description?.trim()) {
        descriptionParts.push(`<p>${release.description.trim()}</p>`);
    }

    const authors = release.actors
        ?.filter((actor) => actor.name)
        .map((actor) => {
            const actorSlug = slugify(actor.name);
            return {
                name: actor.name,
                url: actorSlug ? `${SITE_URL}/model/${actor.id}/${actorSlug}` : `${SITE_URL}/model/${actor.id}`,
            };
        });

    const categories = [...new Set([...(release.collections?.map((collection) => collection.name).filter(Boolean) ?? []), ...(release.tags?.filter((tag) => tag.isVisible !== false && tag.name).map((tag) => tag.name) ?? [])])];

    const item: DataItem = {
        title: release.title,
        link,
        guid: `mofos:scene:${release.id}`,
        description: descriptionParts.join(''),
    };

    if (release.dateReleased) {
        item.pubDate = parseDate(release.dateReleased);
    }
    if (authors && authors.length > 0) {
        item.author = authors;
    }
    if (categories.length > 0) {
        item.category = categories;
    }

    return item;
}
