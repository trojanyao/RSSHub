import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildVideoItems, extractVideosFromHtml, getLimit, SITE_URL } from './utils';

const ORDER_OPTIONS = new Set(['newest', 'trend']);

export const route: Route = {
    path: ['/videos/:orderBy?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/nanairo/videos',
    parameters: {
        orderBy: {
            description: 'Sort order, defaults to `newest`',
            options: [
                { value: 'newest', label: 'Newest' },
                { value: 'trend', label: 'Trend' },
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
            source: ['nanairo.co/', 'nanairo.co/ja', 'nanairo.co/ja/videos', 'nanairo.co/en', 'nanairo.co/en/videos'],
            target: '/videos',
        },
    ],
    name: 'Videos',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const orderBy = ctx.req.param('orderBy') ?? 'newest';
    if (!ORDER_OPTIONS.has(orderBy)) {
        throw new InvalidParameterError(`Unsupported nanairo orderBy: ${orderBy}. Supported: newest, trend.`);
    }

    const limit = getLimit(ctx, 20);
    const listUrl = `${SITE_URL}/ja/videos?orderBy=${orderBy}`;
    const html = await ofetch<string>(listUrl, {
        headers: {
            Accept: 'text/html',
        },
    });

    const { videos } = extractVideosFromHtml(html, limit);
    const items = await buildVideoItems(videos, limit);

    return {
        title: orderBy === 'newest' ? 'nanairo' : 'nanairo | トレンド',
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
