import { load } from 'cheerio';
import type { Context } from 'hono';

import type { Data, DataItem, Route } from '@/types';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

interface AppleMusicArtwork {
    dictionary?: {
        url?: string;
    };
}

interface AppleMusicFeaturedContent {
    heading?: string;
    contentDescriptor?: {
        url?: string;
    };
    artwork?: AppleMusicArtwork;
    detailText?: {
        headline?: string;
        title?: string;
        subtitle?: string;
    };
}

interface AppleMusicSection {
    itemKind?: string;
    items?: Array<{
        title?: string;
        featuredContent?: AppleMusicFeaturedContent;
    }>;
}

interface AppleMusicServerData {
    data?: Array<{
        data?: {
            sections?: AppleMusicSection[];
        };
    }>;
}

function parseChineseDate(headline: string | undefined) {
    if (!headline) {
        return undefined;
    }
    const match = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(headline);
    if (match) {
        return parseDate(`${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`, 'YYYY-MM-DD');
    }
    return parseDate(headline);
}

function resolveArtworkUrl(artwork?: AppleMusicArtwork): string | undefined {
    const template = artwork?.dictionary?.url;
    if (!template) {
        return undefined;
    }
    return template.replace('{w}', '632').replace('{h}', '632').replace('{c}', 'bb').replace('{f}', 'jpg');
}

export const route: Route = {
    path: '/:name/:id',
    name: '音乐人最新发布',
    url: 'music.apple.com',
    maintainers: ['trojanyao'],
    example: '/apple-music/taylor-swift/159260351',
    parameters: {
        name: '音乐人名字（可在 AM 音乐人页面 URL 中找到）',
        id: '音乐人 ID（可在 AM 音乐人页面 URL 中找到）',
    },
    description: 'Apple Music 音乐人最新发布',
    categories: ['multimedia'],
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
    },
    radar: [
        {
            source: ['music.apple.com/cn/artist/:name/:id'],
            target: '/:name/:id',
        },
    ],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const { name, id } = ctx.req.param();
    let encodedName = name;
    try {
        encodedName = encodeURIComponent(decodeURIComponent(name));
    } catch {
        encodedName = encodeURIComponent(name);
    }

    const pageUrl = `https://music.apple.com/cn/artist/${encodedName}/${id}`;
    const response = await ofetch<string>(pageUrl);
    const $ = load(response);

    let artistName = $('h1').first().text().trim() || name;
    const items: DataItem[] = [];

    const rawServerData = $('#serialized-server-data').text().trim();
    if (rawServerData) {
        const parsed = JSON.parse(rawServerData) as AppleMusicServerData;
        const sections = parsed.data?.[0]?.data?.sections ?? [];

        const headerTitle = sections.find((section) => section.itemKind === 'artistDetailHeader')?.items?.[0]?.title?.trim();
        if (headerTitle) {
            artistName = headerTitle;
        }

        const featured = sections.find((section) => section.itemKind === 'artistFeaturedContentAndTracks')?.items?.[0]?.featuredContent;
        if (featured?.detailText?.title && featured.contentDescriptor?.url) {
            const imageUrl = resolveArtworkUrl(featured.artwork);
            const headline = featured.detailText.headline?.trim();
            const subtitle = featured.detailText.subtitle?.trim();

            const descriptionParts: string[] = [];
            if (imageUrl) {
                descriptionParts.push(`<p><img src="${imageUrl}" /></p>`);
            }
            if (headline) {
                descriptionParts.push(`<p>${headline}</p>`);
            }
            if (subtitle) {
                descriptionParts.push(`<p>${subtitle}</p>`);
            }

            const item: DataItem = {
                title: featured.detailText.title.trim(),
                link: featured.contentDescriptor.url,
                description: descriptionParts.join(''),
            };

            const pubDate = parseChineseDate(headline);
            if (pubDate) {
                item.pubDate = pubDate;
            }

            items.push(item);
        }
    }

    return {
        title: `${artistName} 最新发布`,
        link: pageUrl,
        description: `Apple Music ${artistName} 最新发布`,
        logo: 'https://music.apple.com/assets/favicon/favicon-180.png',
        icon: 'https://music.apple.com/assets/favicon/favicon-180.png',
        language: 'zh-CN',
        item: items,
        allowEmpty: true,
    };
}
