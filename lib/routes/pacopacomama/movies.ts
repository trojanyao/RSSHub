import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import type { PacopacomamaListResponse } from './utils';
import { buildMovieItems, getLimit, SITE_URL } from './utils';

const LIST_TYPES: Record<string, { label: string; endpoint: string; pagePath: string }> = {
    newest: {
        label: '新着動画',
        endpoint: '/dyn/phpauto/movie_lists/list_newest_0.json',
        pagePath: '/list/?o=newest',
    },
    weekly: {
        label: '週間人気動画',
        endpoint: '/dyn/phpauto/movie_lists/list_weekly_0.json',
        pagePath: '/list/?o=weekly',
    },
    monthly: {
        label: '月間人気動画',
        endpoint: '/dyn/phpauto/movie_lists/list_monthly_0.json',
        pagePath: '/list/?o=monthly',
    },
};

export const route: Route = {
    path: ['/movies/:type?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pacopacomama/movies',
    parameters: {
        type: {
            description: 'List type, defaults to `newest`',
            options: [
                { value: 'newest', label: 'Newest (新着動画)' },
                { value: 'weekly', label: 'Weekly Popular (週間人気)' },
                { value: 'monthly', label: 'Monthly Popular (月間人気)' },
            ],
            default: 'newest',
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
            source: ['www.pacopacomama.com/', 'www.pacopacomama.com/list', 'www.pacopacomama.com/newmovie'],
            target: '/movies',
        },
        {
            source: ['en.pacopacomama.com/', 'en.pacopacomama.com/list', 'en.pacopacomama.com/newmovie'],
            target: '/movies',
        },
    ],
    name: 'Movies',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const type = ctx.req.param('type') ?? 'newest';
    const config = LIST_TYPES[type];
    if (!config) {
        throw new InvalidParameterError(`Unsupported Pacopacomama list type: ${type}. Supported: newest, weekly, monthly.`);
    }

    const limit = getLimit(ctx, 20);
    const data = await ofetch<PacopacomamaListResponse>(`${SITE_URL}${config.endpoint}`);
    const items = await buildMovieItems((data.Rows ?? []).slice(0, limit));

    return {
        title: type === 'newest' ? 'パコパコママ' : `パコパコママ | ${config.label}`,
        link: `${SITE_URL}${config.pagePath}`,
        language: 'ja',
        item: items,
    };
}
