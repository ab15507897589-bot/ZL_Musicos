import { httpFetch } from '../../request'
import { b64DecodeUnicode, decodeName } from '../../index'

export default {
  regexps: {
    matchLrc: /.+"lyric":"([\w=+/]*)".+/,
  },
  getLyric(songmid) {
    const requestObj = httpFetch(`https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${songmid}&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&platform=yqq`, {
      headers: {
        Referer: 'https://y.qq.com/portal/player.html',
      },
    })
    requestObj.promise = requestObj.promise.then(({ body }) => {
      if (body.code != 0 || !body.lyric) return Promise.reject(new Error('Get lyric failed'))
      return {
        lyric: decodeName(b64DecodeUnicode(body.lyric)),
        // 修复：QQ 音乐多数歌曲不返回 trans 字段，直接 b64DecodeUnicode(undefined) 会抛错，
        // 导致整首歌歌词取用失败。缺失时按空译文处理。
        tlyric: body.trans ? decodeName(b64DecodeUnicode(body.trans)) : '',
      }
    })
    return requestObj
  },
}
