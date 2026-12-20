export interface AyloBrandConfig {
    id: string;
    name: string;
    host: string;
    listPath: string;
    scenePath: string;
    actorPath: string;
    sitePath: string;
}

export const AYLO_BRANDS: Record<string, AyloBrandConfig> = {
    brazzers: {
        id: 'brazzers',
        name: 'Brazzers',
        host: 'www.brazzers.com',
        listPath: '/videos',
        scenePath: '/video',
        actorPath: '/pornstar',
        sitePath: '/site',
    },
    bangbros: {
        id: 'bangbros',
        name: 'BangBros',
        host: 'bangbros.com',
        listPath: '/videos',
        scenePath: '/video',
        actorPath: '/model',
        sitePath: '/site',
    },
    mofos: {
        id: 'mofos',
        name: 'Mofos',
        host: 'www.mofos.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    realitykings: {
        id: 'realitykings',
        name: 'Reality Kings',
        host: 'www.realitykings.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    babes: {
        id: 'babes',
        name: 'Babes',
        host: 'www.babes.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    twistys: {
        id: 'twistys',
        name: 'Twistys',
        host: 'www.twistys.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    digitalplayground: {
        id: 'digitalplayground',
        name: 'Digital Playground',
        host: 'www.digitalplayground.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    fakehub: {
        id: 'fakehub',
        name: 'FakeHub',
        host: 'www.fakehub.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/modelprofile',
        sitePath: '/sites',
    },
    sexyhub: {
        id: 'sexyhub',
        name: 'SexyHub',
        host: 'www.sexyhub.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/modelprofile',
        sitePath: '/sites',
    },
    transangels: {
        id: 'transangels',
        name: 'TransAngels',
        host: 'www.transangels.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    men: {
        id: 'men',
        name: 'Men.com',
        host: 'www.men.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
    seancody: {
        id: 'seancody',
        name: 'Sean Cody',
        host: 'www.seancody.com',
        listPath: '/scenes',
        scenePath: '/scene',
        actorPath: '/model',
        sitePath: '/sites',
    },
};

export const BRAND_OPTIONS = Object.values(AYLO_BRANDS).map((brand) => ({
    label: brand.name,
    value: brand.id,
}));
