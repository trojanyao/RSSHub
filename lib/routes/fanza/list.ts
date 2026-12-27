import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { extractFilterName, fetchContents, FILTERS, FLOORS, formatContentItem, getLimit, normalizeStudioName, resolveFilter, resolveFloor, searchContentIds, SITE_URL } from './utils';

export const route: Route = {
    path: ['/:floor/:filterType/:id', '/:floor'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/fanza/amateur/label/2066385',
    parameters: {
        floor: {
            description: 'FANZA floor',
            options: Object.values(FLOORS).map((floor) => ({
                label: floor.label,
                value: floor.key,
            })),
        },
        filterType: {
            description: 'Optional filter type',
            options: Object.values(FILTERS).map((filter) => ({
                label: filter.label,
                value: filter.key,
            })),
        },
        id: 'Filter numeric ID, e.g. `2066385` from `video.dmm.co.jp/amateur/list/?label=2066385&sort=date`',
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
            source: ['video.dmm.co.jp/:floor/list', 'video.dmm.co.jp/:floor'],
            target: '/:floor',
        },
    ],
    name: 'Video List',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const floor = resolveFloor(ctx.req.param('floor'));
    const filterType = ctx.req.param('filterType');
    const id = ctx.req.param('id');

    let filter: { config: ReturnType<typeof resolveFilter>; id: string } | undefined;
    if (filterType) {
        if (!id || !/^\d+$/.test(id)) {
            throw new InvalidParameterError(`Invalid FANZA ${filterType} ID: ${id ?? ''}. Expected a numeric ID.`);
        }
        filter = {
            config: resolveFilter(filterType),
            id,
        };
    }

    const limit = getLimit(ctx, 20);
    const ids = await searchContentIds(floor, limit, filter);
    const contents = await fetchContents(ids);
    const items = contents.map((content) => formatContentItem(content, floor.key));

    const filterName = extractFilterName(contents, filter);
    const title = filter ? normalizeStudioName(filterName ?? `${filter.config.label} ${filter.id}`) : `FANZA ${floor.label}`;
    const link = filter ? `${SITE_URL}/${floor.key}/list/?${filter.config.key}=${filter.id}&sort=date` : `${SITE_URL}/${floor.key}/list/?sort=date`;

    return {
        title,
        link,
        language: 'ja',
        item: items,
    };
}
