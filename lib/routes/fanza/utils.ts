import type { Context } from 'hono';
import pMap from 'p-map';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

export const SITE_URL = 'https://video.dmm.co.jp';
const GRAPHQL_URL = 'https://api.video.dmm.co.jp/graphql';

export interface FloorConfig {
    key: string;
    enumValue: string;
    label: string;
}

export const FLOORS: Record<string, FloorConfig> = {
    av: { key: 'av', enumValue: 'AV', label: 'ビデオ (AV)' },
    amateur: { key: 'amateur', enumValue: 'AMATEUR', label: '素人 (Amateur)' },
    anime: { key: 'anime', enumValue: 'ANIME', label: 'アニメ' },
    cinema: { key: 'cinema', enumValue: 'CINEMA', label: '成人映画' },
};

export interface FilterConfig {
    key: string;
    graphqlField: 'labelIds' | 'makerIds' | 'actressIds' | 'seriesIds' | 'genreIds';
    label: string;
}

export const FILTERS: Record<string, FilterConfig> = {
    label: { key: 'label', graphqlField: 'labelIds', label: 'レーベル' },
    maker: { key: 'maker', graphqlField: 'makerIds', label: 'メーカー' },
    actress: { key: 'actress', graphqlField: 'actressIds', label: '女優' },
    series: { key: 'series', graphqlField: 'seriesIds', label: 'シリーズ' },
    genre: { key: 'genre', graphqlField: 'genreIds', label: 'ジャンル' },
};

interface NamedEntity {
    id: string;
    name: string;
}

interface SampleImage {
    number?: number;
    imageUrl?: string | null;
    largeImageUrl?: string | null;
}

export interface FanzaContent {
    id: string;
    makerContentId?: string | null;
    duration?: number | null;
    floor?: string;
    title: string;
    description?: string | null;
    deliveryStartDate?: string | null;
    makerReleasedAt?: string | null;
    packageImage?: {
        largeUrl?: string | null;
        mediumUrl?: string | null;
    } | null;
    sampleImages?: SampleImage[] | null;
    actresses?: NamedEntity[] | null;
    directors?: NamedEntity[] | null;
    genres?: NamedEntity[] | null;
    maker?: NamedEntity | null;
    label?: NamedEntity | null;
    series?: NamedEntity | null;
}

interface GraphQLResponse<T> {
    data?: T;
    errors?: Array<{ message?: string }>;
}

interface SearchPPVData {
    legacySearchPPV?: {
        result?: {
            contents?: Array<{
                id: string;
                title: string;
                deliveryStartAt?: string | null;
            }>;
        };
    };
}

interface ContentDetailData {
    ppvContent?: FanzaContent | null;
}

const CONTENT_DETAIL_QUERY = `
query FanzaContentDetail($id: ID!) {
    ppvContent(id: $id) {
        id
        makerContentId
        duration
        floor
        title
        description
        deliveryStartDate
        makerReleasedAt
        packageImage {
            largeUrl
            mediumUrl
        }
        sampleImages {
            number
            imageUrl
            largeImageUrl
        }
        actresses {
            id
            name
        }
        directors {
            id
            name
        }
        genres {
            id
            name
        }
        maker {
            id
            name
        }
        label {
            id
            name
        }
        series {
            id
            name
        }
    }
}
`;

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

export function resolveFloor(floorParam: string | undefined): FloorConfig {
    const key = floorParam?.toLowerCase();
    const config = key ? FLOORS[key] : undefined;
    if (!config) {
        throw new InvalidParameterError(`Unsupported FANZA floor: ${floorParam ?? ''}. Supported: ${Object.keys(FLOORS).join(', ')}`);
    }
    return config;
}

export function resolveFilter(filterParam: string | undefined): FilterConfig {
    const key = filterParam?.toLowerCase();
    const config = key ? FILTERS[key] : undefined;
    if (!config) {
        throw new InvalidParameterError(`Unsupported FANZA filter: ${filterParam ?? ''}. Supported: ${Object.keys(FILTERS).join(', ')}`);
    }
    return config;
}

export async function graphqlFetch<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const response = await ofetch<GraphQLResponse<T>>(GRAPHQL_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Fanza-Device': 'BROWSER',
        },
        body: {
            query,
            variables,
        },
    });

    if (response.errors && response.errors.length > 0 && !response.data) {
        throw new Error(`FANZA GraphQL error: ${response.errors[0]?.message ?? 'Unknown error'}`);
    }

    if (!response.data) {
        throw new Error('FANZA GraphQL returned empty data');
    }

    return response.data;
}

export async function searchContentIds(floor: FloorConfig, limit: number, filter?: { config: FilterConfig; id: string }): Promise<string[]> {
    const filterArg = filter ? `, filter: { ${filter.config.graphqlField}: { ids: [{ id: $filterId }] } }` : '';
    const query = filter
        ? `query FanzaSearch($limit: Int!, $filterId: ID!) { legacySearchPPV(limit: $limit, floor: ${floor.enumValue}, sort: DELIVERY_START_DATE, excludeUndelivered: true${filterArg}) { result { contents { id title deliveryStartAt } } } }`
        : `query FanzaSearch($limit: Int!) { legacySearchPPV(limit: $limit, floor: ${floor.enumValue}, sort: DELIVERY_START_DATE, excludeUndelivered: true) { result { contents { id title deliveryStartAt } } } }`;

    const variables: Record<string, unknown> = filter ? { limit, filterId: filter.id } : { limit };
    const data = await graphqlFetch<SearchPPVData>(query, variables);
    return (data.legacySearchPPV?.result?.contents ?? []).map((content) => content.id);
}

export async function fetchContentDetail(id: string): Promise<FanzaContent | null> {
    const cached = await cache.tryGet(`fanza:content:v2:${id}`, async () => {
        const data = await graphqlFetch<ContentDetailData>(CONTENT_DETAIL_QUERY, { id });
        return data.ppvContent ?? null;
    });

    return cached ?? null;
}

function renderInfoTable(rows: Array<{ label: string; value: string }>): string {
    if (rows.length === 0) {
        return '';
    }
    const body = rows
        .map((row) => `<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">${row.label}</td><td>&nbsp;&nbsp;&nbsp;</td><td>${row.value}</td></tr>`)
        .join('');
    return `<table><tbody>${body}</tbody></table>`;
}

function formatJstDate(isoString: string): string {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
        return isoString;
    }
    const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    const y = jst.getUTCFullYear();
    const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(jst.getUTCDate()).padStart(2, '0');
    return `${y}/${m}/${d}`;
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

export function formatContentItem(content: FanzaContent, floorKey: string): DataItem {
    const link = `${SITE_URL}/${floorKey}/content/?id=${content.id}`;
    const coverUrl = content.packageImage?.largeUrl || content.packageImage?.mediumUrl || undefined;
    const sampleUrls = (content.sampleImages ?? []).map((img) => img.largeImageUrl || img.imageUrl).filter((url): url is string => Boolean(url && url !== coverUrl));

    const dateStr = content.deliveryStartDate || content.makerReleasedAt;
    const infoRows: Array<{ label: string; value: string }> = [];

    const actressLinks = (content.actresses ?? [])
        .filter((actress) => actress.name)
        .map((actress) => `<a href="${SITE_URL}/${floorKey}/list/?actress=${actress.id}&sort=date">${actress.name}</a>`);
    if (actressLinks.length > 0) {
        infoRows.push({ label: '出演者', value: actressLinks.join(' ') });
    }
    if (dateStr) {
        infoRows.push({ label: '配信日', value: formatJstDate(dateStr) });
    }
    if (content.duration && content.duration > 0) {
        infoRows.push({ label: '収録時間', value: `${Math.round(content.duration / 60)}分` });
    }
    if (content.series?.name) {
        infoRows.push({
            label: 'シリーズ',
            value: `<a href="${SITE_URL}/${floorKey}/list/?series=${content.series.id}&sort=date">${content.series.name}</a>`,
        });
    }
    if (content.maker?.name) {
        infoRows.push({
            label: 'メーカー',
            value: `<a href="${SITE_URL}/${floorKey}/list/?maker=${content.maker.id}&sort=date">${normalizeStudioName(content.maker.name)}</a>`,
        });
    }
    const productCode = content.makerContentId || content.id;
    if (productCode) {
        infoRows.push({ label: '品番', value: productCode });
    }

    const descriptionParts: string[] = [];
    const infoHtml = renderInfoTable(infoRows);
    if (infoHtml) {
        descriptionParts.push(infoHtml);
    }
    if (coverUrl) {
        descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
    }
    if (sampleUrls.length > 0) {
        descriptionParts.push(renderTwoColumnGrid(sampleUrls));
    }

    const authors: Array<{ name: string; url?: string }> = [];
    if (content.maker?.name) {
        authors.push({
            name: normalizeStudioName(content.maker.name),
            url: `${SITE_URL}/${floorKey}/list/?maker=${content.maker.id}&sort=date`,
        });
    } else if (content.label?.name) {
        authors.push({
            name: normalizeStudioName(content.label.name),
            url: `${SITE_URL}/${floorKey}/list/?label=${content.label.id}&sort=date`,
        });
    }

    const categories = [...new Set([content.maker?.name, content.label?.name, content.series?.name, ...(content.genres?.map((genre) => genre.name) ?? [])].filter((name): name is string => Boolean(name)))];

    const item: DataItem = {
        title: content.title,
        link,
        guid: `fanza:content:${content.id}`,
        description: descriptionParts.join(''),
    };

    if (dateStr) {
        item.pubDate = parseDate(dateStr);
    }
    if (authors.length > 0) {
        item.author = authors;
    }
    if (categories.length > 0) {
        item.category = categories;
    }

    return item;
}

export async function fetchContents(ids: string[]): Promise<FanzaContent[]> {
    const results = await pMap(ids, (id) => fetchContentDetail(id), { concurrency: 5 });
    return results.filter((content): content is FanzaContent => Boolean(content));
}

const COMMON_STUDIO_NAMES: Record<string, string> = {
    'ケイ・エム・プロデュース': 'KM Produce',
    マドンナ: 'Madonna',
    ムーディーズ: 'MOODYZ',
    'エスワン ナンバーワンスタイル': 'S1',
    アイデアポケット: 'IdeaPocket',
    アタッカーズ: 'Attackers',
    プレミアム: 'PREMIUM',
    フィッチ: 'Fitch',
    ワンズファクトリー: 'WANZ FACTORY',
    プレステージ: 'PRESTIGE',
    'ソフト・オン・デマンド': 'SOD',
    'SODクリエイト': 'SOD Create',
};

export function normalizeStudioName(name: string): string {
    const trimmed = name.trim();
    return COMMON_STUDIO_NAMES[trimmed] ?? trimmed;
}

export function extractFilterName(contents: FanzaContent[], filter?: { config: FilterConfig; id: string }): string | undefined {
    if (!filter || contents.length === 0) {
        return undefined;
    }
    const first = contents[0];
    switch (filter.config.key) {
        case 'label':
            return first.label?.name;
        case 'maker':
            return first.maker?.name;
        case 'series':
            return first.series?.name;
        case 'actress':
            return first.actresses?.find((a) => a.id === filter.id)?.name;
        case 'genre':
            return first.genres?.find((g) => g.id === filter.id)?.name;
        default:
            return undefined;
    }
}
