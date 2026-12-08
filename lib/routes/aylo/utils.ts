import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

import type { AyloBrandConfig } from './brands';
import { AYLO_BRANDS } from './brands';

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

export interface AyloActor {
    id: number;
    name: string;
    bio?: string;
}

export interface AyloCollection {
    id: number;
    name: string;
    shortName?: string;
    description?: string;
}

export interface AyloTag {
    id: number;
    name: string;
    isVisible?: boolean;
}

export interface AyloRelease {
    id: number;
    title: string;
    description?: string;
    dateReleased?: string;
    actors?: AyloActor[];
    collections?: AyloCollection[];
    tags?: AyloTag[];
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

export function resolveBrand(brandParam: string | undefined): AyloBrandConfig {
    const key = brandParam?.toLowerCase();
    const brand = key ? AYLO_BRANDS[key] : undefined;
    if (!brand) {
        const supported = Object.keys(AYLO_BRANDS).join(', ');
        throw new InvalidParameterError(`Unsupported Aylo brand: ${brandParam ?? ''}. Supported brands: ${supported}`);
    }
    return brand;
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

function extractTokenFromHeaders(headers: Headers): string | undefined {
    const cookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? ''];
    for (const cookie of cookies) {
        const match = cookie.match(/(?:^|;\s*)instance_token=([^;]+)/);
        if (match?.[1]) {
            return match[1];
        }
    }
    return undefined;
}

function extractTokenFromHtml(html: string): string | undefined {
    const jwtFieldMatch = /"jwt":"(eyJ[\w-]+\.[\w-]+\.[\w-]+)"/.exec(html);
    if (jwtFieldMatch?.[1]) {
        return jwtFieldMatch[1];
    }
    const genericJwtMatch = /eyJ[\w-]+\.[\w-]+\.[\w-]+/.exec(html);
    return genericJwtMatch?.[0];
}

export async function getInstanceToken(brand: AyloBrandConfig): Promise<string> {
    const siteUrl = `https://${brand.host}`;
    const token = await cache.tryGet(
        `aylo:instance_token:${brand.id}`,
        async () => {
            const headResponse = await ofetch.raw(siteUrl, { method: 'HEAD' });
            const headToken = extractTokenFromHeaders(headResponse.headers);
            if (headToken) {
                return headToken;
            }

            const getResponse = await ofetch.raw(siteUrl, { responseType: 'text' });
            const cookieToken = extractTokenFromHeaders(getResponse.headers);
            if (cookieToken) {
                return cookieToken;
            }

            const htmlToken = typeof getResponse._data === 'string' ? extractTokenFromHtml(getResponse._data) : undefined;
            if (htmlToken) {
                return htmlToken;
            }

            throw new Error(`Failed to obtain instance_token for ${brand.name} (${brand.host})`);
        },
        3600,
        false
    );

    if (!token) {
        throw new Error(`Failed to obtain instance_token for ${brand.name}`);
    }

    return token;
}

export async function apiFetch<T>(brand: AyloBrandConfig, path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const token = await getInstanceToken(brand);
    return ofetch<T>(`${API_BASE}${path}`, {
        headers: {
            instance: token,
        },
        query,
    });
}

export async function getCollections(brand: AyloBrandConfig): Promise<AyloCollection[]> {
    const collections = await cache.tryGet(
        `aylo:collections:${brand.id}`,
        async () => {
            const data = await apiFetch<ApiListResponse<AyloCollection>>(brand, '/v1/collections', {
                limit: 100,
            });
            return data.result ?? [];
        },
        3600,
        false
    );

    return collections ?? [];
}

function pickImageUrl(release: AyloRelease): string | undefined {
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

function pickPreviewVideo(release: AyloRelease): string | undefined {
    const files = release.videos?.mediabook?.files;
    if (!files) {
        return undefined;
    }

    const formatPriority = ['720p', '480p', '320p'] as const;
    for (const format of formatPriority) {
        const url = files[format]?.urls?.view;
        if (url) {
            return url;
        }
    }

    for (const file of Object.values(files)) {
        if (file?.urls?.view) {
            return file.urls.view;
        }
    }

    return undefined;
}

export function formatReleaseItem(brand: AyloBrandConfig, release: AyloRelease): DataItem {
    const siteUrl = `https://${brand.host}`;
    const slug = slugify(release.title);
    const link = slug ? `${siteUrl}${brand.scenePath}/${release.id}/${slug}` : `${siteUrl}${brand.scenePath}/${release.id}`;
    const posterUrl = pickImageUrl(release);
    const previewVideoUrl = pickPreviewVideo(release);

    const descriptionParts: string[] = [];
    if (posterUrl) {
        descriptionParts.push(`<p><img src="${posterUrl}" /></p>`);
    }
    if (previewVideoUrl) {
        const posterAttr = posterUrl ? ` poster="${posterUrl}"` : '';
        descriptionParts.push(`<p><video controls preload="none"${posterAttr}><source src="${previewVideoUrl}" type="video/mp4" /></video></p>`);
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
                url: actorSlug ? `${siteUrl}${brand.actorPath}/${actor.id}/${actorSlug}` : `${siteUrl}${brand.actorPath}/${actor.id}`,
            };
        });

    const categories = [...new Set([...(release.collections?.map((collection) => collection.name).filter(Boolean) ?? []), ...(release.tags?.filter((tag) => tag.isVisible !== false && tag.name).map((tag) => tag.name) ?? [])])];

    const item: DataItem = {
        title: release.title,
        link,
        guid: `aylo:${brand.id}:scene:${release.id}`,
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
