import { getCachedIsTV } from '@/utils/tvMode'
import { Navigation } from 'react-native-navigation'
// import { InteractionManager } from 'react-native'

import {
  HOME_SCREEN,
  PLAY_DETAIL_SCREEN,
  SONGLIST_DETAIL_SCREEN,
  COMMENT_SCREEN,
  TV_HOME_SCREEN,
  TV_PLAYER_SCREEN,
  TV_SEARCH_SCREEN,
  TV_QUEUE_SCREEN,
  TV_HISTORY_SCREEN,
  TV_SETTINGS_SCREEN,
  TV_DETAIL_SCREEN,
  TV_MYLIST_SCREEN,
  TV_RENAME_SCREEN,
  TV_PREFERENCES_SCREEN,
  TV_SINGER_SCREEN,
  PACT_MODAL,
  SYNC_MODE_MODAL,
} from './screenNames'

import themeState from '@/store/theme/state'
import settingState from '@/store/setting/state'
import { getTVPalette, normalizeTVThemeMode, resolveEffectiveTVTheme, resolveTVThemeColor } from '@/theme/tvPalette'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { getStatusBarStyle } from './utils'
import { windowSizeTools } from '@/utils/windowSizeTools'
import { type ListInfoItem } from '@/store/songlist/state'
import type { TVDetailPayload, TVSingerPayload } from '@/screens/TV/types'

/**
 * TV 鍘熺敓瀵艰埅瀹瑰櫒搴曡壊銆?
 *
 * P7-c锛坴1.9.35锛夛細鍘熸潵鍥哄畾 '#060810'锛屽垏鍒般€岄殢韬惉/妯?娣辨捣/鐞ョ弨銆嶆椂锛?
 * 椤甸潰杞満锛坧ush/pop 鍔ㄧ敾锛夋湡闂翠細闇插嚭杩欏眰鏃ф繁钃濋粦锛岃鎰熶笂灏辨槸銆屼富棰樻病鐢熸晥銆嶃€?
 * 鐜板湪鏀逛负浠庡綋鍓嶇殑 TV 涓婚璁剧疆瀹炴椂绠楀嚭鐢诲竷鑹层€?
 */
const resolveTVBackgroundColor = (): string => {
  const isLight = resolveEffectiveTVTheme(
    normalizeTVThemeMode(settingState.setting['tv.themeMode'], !!settingState.setting['tv.playerLightTheme']),
    themeState.shouldUseDarkColors ? 'dark' : 'light',
  ) === 'light'
  return getTVPalette(isLight, resolveTVThemeColor(settingState.setting['tv.themeColor'])).playerCanvas
}

const TV_PUSH_ANIMATION = {
  content: {
    alpha: {
      from: 0,
      to: 1,
      duration: 220,
    },
    translationY: {
      from: 16,
      to: 0,
      duration: 220,
    },
  },
  element: {
    alpha: {
      from: 0,
      duration: 220,
    },
  },
}

const TV_POP_ANIMATION = {
  content: {
    alpha: {
      from: 1,
      to: 0,
      duration: 160,
    },
    translationY: {
      from: 0,
      to: 12,
      duration: 160,
    },
  },
}

export async function pushHomeScreen() {
  const theme = themeState.theme

  if (getCachedIsTV()) {
    return Navigation.setRoot({
      root: {
        stack: {
          children: [{
            component: {
              name: TV_HOME_SCREEN,
              options: {
                topBar: {
                  visible: false,
                  height: 0,
                  drawBehind: false,
                },
                statusBar: {
                  drawBehind: true,
                  visible: false,
                  style: getStatusBarStyle(theme.isDark),
                  backgroundColor: 'transparent',
                },
                navigationBar: {
                  backgroundColor: resolveTVBackgroundColor(),
                },
                layout: {
                  componentBackgroundColor: resolveTVBackgroundColor(),
                },
              },
            },
          }],
        },
      },
    })
  }

  return Navigation.setRoot({
    root: {
      stack: {
        children: [{
          component: {
            name: HOME_SCREEN,
            options: {
              topBar: {
                visible: false,
                height: 0,
                drawBehind: false,
              },
              statusBar: {
                drawBehind: true,
                visible: true,
                style: getStatusBarStyle(theme.isDark),
                backgroundColor: 'transparent',
              },
              navigationBar: {
                // visible: false,
                backgroundColor: theme['c-content-background'],
              },
              layout: {
                componentBackgroundColor: theme['c-content-background'],
              },
            },
          },
        }],
      },
    },
  })
}
export function pushPlayDetailScreen(componentId: string, skipAnimation = false) {
  /*
    Navigation.setDefaultOptions({
      topBar: {
        background: {
          color: '#039893',
        },
        title: {
          color: 'white',
        },
        backButton: {
          title: '', // Remove previous screen name from back button
          color: 'white',
        },
        buttonColor: 'white',
      },
      statusBar: {
        style: 'light',
      },
      layout: {
        orientation: ['portrait'],
      },
      bottomTabs: {
        titleDisplayMode: 'alwaysShow',
      },
      bottomTab: {
        textColor: 'gray',
        selectedTextColor: 'black',
        iconColor: 'gray',
        selectedIconColor: 'black',
      },
    })
  */
  requestAnimationFrame(() => {
    const theme = themeState.theme

    void Navigation.push(componentId, {
      component: {
        name: PLAY_DETAIL_SCREEN,
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: true,
            style: getStatusBarStyle(theme.isDark),
            backgroundColor: 'transparent',
          },
          navigationBar: {
            // visible: false,
            backgroundColor: theme['c-content-background'],
          },
          layout: {
            componentBackgroundColor: theme['c-content-background'],
          },
          animations: {
            push: skipAnimation ? {} : {
              sharedElementTransitions: [
                {
                  fromId: NAV_SHEAR_NATIVE_IDS.playDetail_pic,
                  toId: NAV_SHEAR_NATIVE_IDS.playDetail_pic,
                  interpolation: { type: 'spring' },
                },
              ],
              elementTransitions: [
                {
                  id: NAV_SHEAR_NATIVE_IDS.playDetail_header,
                  alpha: {
                    from: 0, // We don't declare 'to' value as that is the element's current alpha value, here we're essentially animating from 0 to 1
                    duration: 300,
                  },
                  translationY: {
                    from: -32, // Animate translationY from 16dp to 0dp
                    duration: 300,
                  },
                },
                {
                  id: NAV_SHEAR_NATIVE_IDS.playDetail_player,
                  alpha: {
                    from: 0, // We don't declare 'to' value as that is the element's current alpha value, here we're essentially animating from 0 to 1
                    duration: 300,
                  },
                  translationY: {
                    from: 32, // Animate translationY from 16dp to 0dp
                    duration: 300,
                  },
                },
              ],
              // content: {
              //   translationX: {
              //     from: windowSizeTools.getSize().width,
              //     to: 0,
              //     duration: 300,
              //   },
              // },
            },
            pop: {
              content: {
                translationX: {
                  from: 0,
                  to: windowSizeTools.getSize().width,
                  duration: 300,
                },
              },
            },
          },
        },
      },
    })
  })
}
export function pushSonglistDetailScreen(componentId: string, info: ListInfoItem) {
  const theme = themeState.theme

  requestAnimationFrame(() => {
    void Navigation.push(componentId, {
      component: {
        name: SONGLIST_DETAIL_SCREEN,
        passProps: {
          info,
        },
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: true,
            style: getStatusBarStyle(theme.isDark),
            backgroundColor: 'transparent',
          },
          navigationBar: {
            // visible: false,
            backgroundColor: theme['c-content-background'],
          },
          layout: {
            componentBackgroundColor: theme['c-content-background'],
          },
          animations: {
            push: {
              sharedElementTransitions: [
                {
                  fromId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_from_${info.id}`,
                  toId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`,
                  interpolation: { type: 'spring' },
                },
              ],
              elementTransitions: [
                {
                  id: NAV_SHEAR_NATIVE_IDS.songlistDetail_title,
                  alpha: {
                    from: 0, // We don't declare 'to' value as that is the element's current alpha value, here we're essentially animating from 0 to 1
                    duration: 300,
                  },
                  translationX: {
                    from: 16, // Animate translationX from 16dp to 0dp
                    duration: 300,
                  },
                },
              ],
              // content: {
              //   scaleX: {
              //     from: 1.2,
              //     to: 1,
              //     duration: 200,
              //   },
              //   scaleY: {
              //     from: 1.2,
              //     to: 1,
              //     duration: 200,
              //   },
              // },
            },
          },
        },
      },
    })
  })
}
export function pushCommentScreen(componentId: string, musicInfo: LX.Music.MusicInfo) {
  const theme = themeState.theme

  requestAnimationFrame(() => {
    void Navigation.push(componentId, {
      component: {
        name: COMMENT_SCREEN,
        passProps: {
          musicInfo,
        },
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: true,
            style: getStatusBarStyle(theme.isDark),
            backgroundColor: 'transparent',
          },
          navigationBar: {
            // visible: false,
            backgroundColor: theme['c-content-background'],
          },
          layout: {
            componentBackgroundColor: theme['c-content-background'],
          },
        },
      },
    })
  })
}
export function showPactModal() {
  const theme = themeState.theme

  void Navigation.showModal({
    stack: {
      children: [{
        component: {
          name: PACT_MODAL,
          options: {
            topBar: {
              visible: false,
              height: 0,
              drawBehind: false,
            },
            statusBar: {
              drawBehind: true,
              visible: true,
              style: getStatusBarStyle(theme.isDark),
              backgroundColor: 'transparent',
            },
            navigationBar: {
              backgroundColor: theme['c-content-background'],
            },
            layout: {
              componentBackgroundColor: 'rgba(0,0,0,0.5)',
            },
          },
        },
      }],
    },
  })
}

export function showSyncModeModal() {
  const theme = themeState.theme

  void Navigation.showModal({
    stack: {
      children: [{
        component: {
          name: SYNC_MODE_MODAL,
          options: {
            topBar: {
              visible: false,
              height: 0,
              drawBehind: false,
            },
            statusBar: {
              drawBehind: true,
              visible: true,
              style: getStatusBarStyle(theme.isDark),
              backgroundColor: 'transparent',
            },
            navigationBar: {
              backgroundColor: theme['c-content-background'],
            },
            layout: {
              componentBackgroundColor: 'rgba(0,0,0,0.5)',
            },
          },
        },
      }],
    },
  })
}

export const pushTVPlayerScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_PLAYER_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVSearchScreen = (componentId: string, initialKeyword?: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_SEARCH_SCREEN,
      passProps: initialKeyword ? { initialKeyword } : undefined,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVQueueScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_QUEUE_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVHistoryScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_HISTORY_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVSettingsScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_SETTINGS_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVDetailScreen = (componentId: string, payload: TVDetailPayload) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_DETAIL_SCREEN,
      passProps: {
        payload,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVMyListScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_MYLIST_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVRenameScreen = (componentId: string, payload: { id: string, name: string }) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_RENAME_SCREEN,
      passProps: {
        ...payload,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVPreferencesScreen = (componentId: string) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_PREFERENCES_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

export const pushTVSingerScreen = (componentId: string, payload: TVSingerPayload) => {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TV_SINGER_SCREEN,
      passProps: {
        payload,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
          drawBehind: false,
        },
        statusBar: {
          drawBehind: true,
          visible: false,
          style: getStatusBarStyle(theme.isDark),
        },
        navigationBar: {
          backgroundColor: resolveTVBackgroundColor(),
        },
        layout: {
          componentBackgroundColor: resolveTVBackgroundColor(),
        },
        animations: {
          push: TV_PUSH_ANIMATION,
          pop: TV_POP_ANIMATION,
        },
      },
    },
  })
}

