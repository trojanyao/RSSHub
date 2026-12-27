import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildVideoItems, extractVideoPaths, getLimit, SITE_URL } from './utils';

const SORT_PAGES: Record<string, { label: string; path: string; sectionHeading?: string }> = {
    latest: {
        label: 'Latest Videos',
        path: '/',
        sectionHeading: 'Latest',
    },
    'top-rated': {
        label: 'Top Rated',
        path: '/top-rated',
    },
};

export const route: Route = {
    path: ['/videos/:sort?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/bbcpie/videos',
    parameters: {
        sort: {
            description: 'Sort order, defaults to `latest`',
            options: [
                { value: 'latest', label: 'Latest Videos' },
                { value: 'top-rated', label: 'Top Rated' },
            ],
            default: 'latest',
        },
    },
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
            title: 'Latest Videos',
            source: ['bbcpie.com/'],
            target: '/videos',
        },
        {
            title: 'Top Rated',
            source: ['bbcpie.com/top-rated'],
            target: '/videos/top-rated',
        },
    ],
    name: 'Videos',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const sort = ctx.req.param('sort') ?? 'latest';
    const config = SORT_PAGES[sort];
    if (!config) {
        throw new InvalidParameterError(`Unsupported BBC Pie sort: ${sort}. Supported: latest, top-rated.`);
    }

    const limit = getLimit(ctx, 20);
    const pageUrl = `${SITE_URL}${config.path}`;
    const html = await ofetch(pageUrl);
    const { videoPaths } = extractVideoPaths(html, limit, config.sectionHeading);
    const items = await buildVideoItems(videoPaths);

    return {
        title: sort === 'latest' ? 'BBC Pie' : `BBC Pie | ${config.label}`,
        link: pageUrl,
        language: 'en',
        item: items,
    };
}
