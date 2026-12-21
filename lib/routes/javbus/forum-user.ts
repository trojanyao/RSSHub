import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import { config } from '@/config';
import ConfigNotFoundError from '@/errors/types/config-not-found';
import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

const FORUM_BASE = 'https://www.javbus.com/forum/';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

async function fetchThreadDetail(link: string, fallbackTitle: string, cookie: string): Promise<DataItem> {
    const cached = await cache.tryGet(`javbus:forum:thread:${link}`, async () => {
        const html = await ofetch<string>(link, {
            headers: {
                Cookie: cookie,
                'User-Agent': config.trueUA,
            },
        });
        const $ = load(html);

        const subjectEl = $('#thread_subject').first().clone();
        subjectEl.children().remove();
        const title = subjectEl.text().trim() || fallbackTitle;

        const $authi = $('.authi.mb5').first();
        const author = $authi.find('a').first().text().trim() || undefined;

        const spanTitleDate = $authi.find('span[title]').first().attr('title')?.trim();
        const authiText = $authi.text().replaceAll(/\s+/g, ' ').trim();
        const dateMatch = /(\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?)/.exec(spanTitleDate || authiText);
        const pubDateStr = dateMatch?.[1];

        const $msg = $('div#postlist td[id^=postmessage_]').first();
        $msg.find('script, style').remove();
        $msg.find('em').each((_, el) => {
            const text = $(el).text().trim();
            if (text === '複製代碼' || text === '复制代码') {
                $(el).remove();
            }
        });

        $msg.find('img').each((_, el) => {
            const $img = $(el);
            const zoomFile = $img.attr('zoomfile')?.trim();
            const file = $img.attr('file')?.trim();
            const src = $img.attr('src')?.trim();
            const rawUrl = zoomFile || file || src;
            if (!rawUrl || rawUrl.endsWith('none.gif')) {
                $img.remove();
                return;
            }
            $img.attr('src', new URL(rawUrl, link).href);
            $img.removeAttr('file');
            $img.removeAttr('zoomfile');
            $img.removeAttr('onclick');
            $img.removeAttr('onmouseover');
        });

        $msg.find('a[href]').each((_, el) => {
            const $a = $(el);
            const href = $a.attr('href')?.trim();
            if (href && !href.startsWith('javascript:') && !href.startsWith('magnet:') && !href.startsWith('#')) {
                $a.attr('href', new URL(href, link).href);
            }
        });

        const item: DataItem = {
            title,
            link,
            description: $msg.html()?.trim() || '',
        };

        if (pubDateStr) {
            item.pubDate = timezone(parseDate(pubDateStr), +8);
        }
        if (author) {
            item.author = author;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch JavBus forum thread: ${link}`);
    }

    return cached;
}

export const route: Route = {
    path: '/forum/user/:uid',
    categories: ['multimedia'],
    view: ViewType.Articles,
    example: '/javbus/forum/user/458927',
    parameters: {
        uid: 'JavBus forum user UID from `home.php?mod=space&uid=:uid&do=thread&view=me`',
    },
    features: {
        requireConfig: [
            {
                name: 'JAVBUS_FORUM_COOKIE',
                description: 'JavBus forum Cookie (contains `4fJN_2132_saltkey` and `4fJN_2132_auth`)',
            },
        ],
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    name: 'Forum User Threads',
    maintainers: ['trojanyao'],
    handler: async (ctx: Context): Promise<Data> => {
        const uid = ctx.req.param('uid')?.trim();
        if (!uid || !/^\d+$/.test(uid)) {
            throw new InvalidParameterError(`Invalid JavBus forum uid: ${uid ?? ''}`);
        }

        const cookie = config.javbus?.forumCookie || process.env.JAVBUS_FORUM_COOKIE;
        if (!cookie) {
            throw new ConfigNotFoundError('JAVBUS_FORUM_COOKIE is required to access JavBus forum user threads.');
        }

        const limit = getRouteLimit(ctx, 20);
        const listUrl = `${FORUM_BASE}home.php?mod=space&uid=${uid}&do=thread&view=me`;

        const html = await ofetch<string>(listUrl, {
            headers: {
                Cookie: cookie,
                'User-Agent': config.trueUA,
            },
        });
        const $ = load(html);

        if ($('form[name="login"]').length > 0 || $('title').text().includes('Age Verification')) {
            throw new ConfigNotFoundError('JAVBUS_FORUM_COOKIE is invalid or expired.');
        }

        const pageTitle = $('title').text().trim() || `JavBus Forum User ${uid}`;
        const seen = new Set<string>();
        const entries: Array<{ link: string; title: string }> = [];

        $('form#delform table tr, .tl table tr').each((_, tr) => {
            if (entries.length >= limit) {
                return;
            }
            const $a = $(tr).find('th a[href*="viewthread"], th a[href*="thread-"]').first();
            const href = $a.attr('href')?.trim();
            if (!href) {
                return;
            }
            const link = new URL(href, FORUM_BASE).href;
            if (seen.has(link)) {
                return;
            }
            seen.add(link);
            entries.push({
                link,
                title: $a.text().trim() || link,
            });
        });

        const items = await pMap(entries, (entry) => fetchThreadDetail(entry.link, entry.title, cookie), { concurrency: 5 });

        return {
            title: pageTitle,
            link: listUrl,
            language: 'zh-TW',
            item: items,
        };
    },
};
