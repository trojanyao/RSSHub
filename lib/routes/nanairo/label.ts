import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import { buildVideoItems, extractVideosFromHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/label/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/nanairo/label/2',
    parameters: {
        id: 'Label numeric ID, e.g. `2` from `nanairo.co/ja/labels/2`',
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
            source: ['nanairo.co/ja/labels/:id', 'nanairo.co/en/labels/:id'],
            target: '/label/:id',
        },
    ],
    name: 'Label Videos',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid label ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getLimit(ctx, 20);
    const labelUrl = `${SITE_URL}/ja/labels/${id}`;
    const html = await ofetch<string>(labelUrl, {
        headers: {
            Accept: 'text/html',
        },
    });

    const { pageTitle, videos } = extractVideosFromHtml(html, limit);
    const items = await buildVideoItems(videos, limit);

    return {
        title: `nanairo | ${pageTitle || id}`,
        link: labelUrl,
        language: 'ja',
        item: items,
    };
}
