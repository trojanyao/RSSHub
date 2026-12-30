import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildVideoItems, extractVideosFromHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/cast/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/nanairo/cast/1675',
    parameters: {
        id: 'Cast numeric ID, e.g. `1675` from `nanairo.co/ja/casts/1675`',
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
            source: ['nanairo.co/ja/casts/:id', 'nanairo.co/en/casts/:id'],
            target: '/cast/:id',
        },
    ],
    name: 'Cast Videos',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid cast ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getLimit(ctx, 20);
    const castUrl = `${SITE_URL}/ja/casts/${id}`;
    const html = await ofetch<string>(castUrl, {
        headers: {
            Accept: 'text/html',
        },
    });

    const { pageTitle, videos } = extractVideosFromHtml(html, limit);
    const items = await buildVideoItems(videos, limit);

    return {
        title: `nanairo | ${pageTitle || id}`,
        link: castUrl,
        language: 'ja',
        item: items,
    };
}
