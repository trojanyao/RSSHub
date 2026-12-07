import { load } from 'cheerio';
import type { Context } from 'hono';

import type { Data, DataItem, Route } from '@/types';
import logger from '@/utils/logger';
import { getPlaywrightPage } from '@/utils/playwright';

export const route: Route = {
    path: '/:search',
    name: '作品搜索',
    url: 'mgstage.com',
    maintainers: ['trojanyao'],
    example: '/mgstage/search_word=&series%5B%5D=人妻ランジェリーナ_0&sort=new&list_cnt=120&type=top',
    parameters: { search: '页面搜索参数，`cSearch.php?` 之后的部分' },
    description: 'MGS 動画作品更新',
    categories: ['multimedia'],
    features: {
        requireConfig: false,
        requirePuppeteer: true,
        antiCrawler: true,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
    },
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const { search } = ctx.req.param();
    const url = `https://www.mgstage.com/search/cSearch.php?${search}`;

    logger.http(`Requesting ${url}`);
    const { page, destroy } = await getPlaywrightPage(url, {
        gotoConfig: {
            waitUntil: 'domcontentloaded',
        },
        onBeforeLoad: async (page, context) => {
            await context?.addCookies([
                {
                    name: 'adc',
                    value: '1',
                    domain: '.mgstage.com',
                    path: '/',
                    httpOnly: false,
                    secure: true,
                    sameSite: 'Lax',
                },
            ]);
            await page.route('**/*', (route) => (route.request().resourceType() === 'document' ? route.continue() : route.abort()));
        },
    });

    let response: string;
    try {
        response = await page.content();
    } finally {
        await destroy();
    }

    const $ = load(response);
    const title = $('#center_column > ul > li:nth-child(7) > a').text().trim() || 'MGS動画';

    const items: DataItem[] = $('.product_list_item')
        .toArray()
        .map((item) => {
            const foundItem = $(item);
            const a = foundItem.find('a.title');
            const img = foundItem.find('h5 > a > img');
            const src = img.attr('src');
            const imageUrl = src ? src.replace('pf_o2', 'pb_e') : '';

            const previews = src
                ? Array.from({ length: 20 }, (_, idx) => {
                      const capSrc = src.replace('pf_o2', () => `cap_e_${idx}`);
                      return `<img src="${capSrc}"/>`;
                  }).join('')
                : '';

            const cover = imageUrl ? `<img src="${imageUrl}"/>` : '';

            return {
                title: a.text().trim(),
                link: new URL(a.attr('href')!, 'https://www.mgstage.com').href,
                author: foundItem.find('a.actor_name').text().trim() || undefined,
                description: `${cover}${previews}`,
            };
        });

    return {
        title,
        link: url,
        description: `${title} 作品更新`,
        language: 'ja',
        item: items,
    };
}
