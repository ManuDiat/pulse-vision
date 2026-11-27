"""Test temporaire : compare jeton invité (notre recette) et FxTwitter sur toute la liste."""
import json, re, time, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone, timedelta

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA"
COMPTES = open("outils/sonde/comptes.txt").read().split()
NOW = datetime.now(timezone.utc)

def req(url, headers=None, data=None, method=None):
    h = {"User-Agent": UA}; h.update(headers or {})
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h, method=method), timeout=25) as r:
            return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, {}, repr(e)

qids = {}
for path in ["twscrape/api.py"]:
    _, _, py = req("https://raw.githubusercontent.com/vladkens/twscrape/main/" + path)
    for name, qid in re.findall(r'OP_(\w+)\s*=\s*"([A-Za-z0-9_-]+)/\w+"', py):
        qids[name] = qid
F = {k: True for k in ["responsive_web_graphql_exclude_directive_enabled","verified_phone_label_enabled","creator_subscriptions_tweet_preview_api_enabled","responsive_web_graphql_timeline_navigation_enabled","responsive_web_graphql_skip_user_profile_image_extensions_enabled","c9s_tweet_anatomy_moderator_badge_enabled","tweetypie_unmention_optimization_enabled","responsive_web_edit_tweet_api_enabled","graphql_is_translatable_rweb_tweet_is_translatable_enabled","view_counts_everywhere_api_enabled","longform_notetweets_consumption_enabled","responsive_web_twitter_article_tweet_consumption_enabled","tweet_awards_web_tipping_enabled","freedom_of_speech_not_reach_fetch_enabled","standardized_nudges_misinfo","tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled","rweb_video_timestamps_enabled","longform_notetweets_rich_text_read_enabled","longform_notetweets_inline_media_enabled","responsive_web_enhance_cards_enabled","hidden_profile_subscriptions_enabled","subscriptions_verification_info_is_identity_verified_enabled","subscriptions_verification_info_verified_since_enabled","highlights_tweets_tab_ui_enabled","responsive_web_twitter_article_notes_tab_enabled","subscriptions_feature_can_gift_premium","communities_web_enable_tweet_community_results_fetch","articles_preview_enabled","creator_subscriptions_quote_tweet_preview_enabled","rweb_tipjar_consumption_enabled","premium_content_api_read_enabled","profile_label_improvements_pcf_label_in_post_enabled","responsive_web_grok_analyze_post_followups_enabled","responsive_web_grok_share_attachment_enabled","responsive_web_jetfuel_frame","responsive_web_grok_image_annotation_enabled","responsive_web_grok_analysis_button_from_backend","responsive_web_grok_analyze_button_fetch_trends_enabled","responsive_web_grok_show_grok_translated_post","responsive_web_grok_community_note_auto_translation_is_enabled","payments_enabled","rweb_xchat_enabled","responsive_web_profile_redirect_enabled","responsive_web_grok_imagine_annotation_enabled"]}

state = {"gt": None, "used": 0, "tokens": 0}
def token():
    st, _, b = req("https://api.x.com/1.1/guest/activate.json", {"Authorization": "Bearer " + BEARER}, data=b"", method="POST")
    state["gt"] = json.loads(b).get("guest_token") if st == 200 else None
    state["used"] = 0; state["tokens"] += 1

def gql(name, var):
    if state["gt"] is None or state["used"] >= 45:
        token()
    state["used"] += 1
    url = f"https://api.x.com/graphql/{qids[name]}/{name}?" + urllib.parse.urlencode({"variables": json.dumps(var), "features": json.dumps(F)})
    return req(url, {"Authorization": "Bearer " + BEARER, "x-guest-token": state["gt"] or "", "x-twitter-active-user": "yes", "Referer": "https://x.com/"})

def dates_from(body, author_id):
    out = []
    for m in re.finditer(r'"created_at":"([A-Z][a-z]{2} [A-Z][a-z]{2} \d\d \d\d:\d\d:\d\d \+0000 \d{4})"', body):
        try:
            out.append(datetime.strptime(m.group(1), "%a %b %d %H:%M:%S %z %Y"))
        except Exception:
            pass
    return out

def fx(u):
    for essai in range(3):
        st, _, b = req(f"https://api.fxtwitter.com/2/profile/{u}/statuses")
        try:
            r = json.loads(b).get("results") or []
        except Exception:
            r = []
        if r:
            return len(r), essai + 1
        time.sleep(5)
    return 0, 3

recap = {"invite_ok": 0, "invite_chrono": 0, "fx_ok": 0, "aucun": []}
for u in COMPTES:
    st, hd, b = gql("UserByScreenName", {"screen_name": u})
    try:
        uid = json.loads(b)["data"]["user"]["result"]["rest_id"]
    except Exception:
        uid = None
    n14 = 0; newest = "-"; inv = f"profil {st}"
    if uid:
        st, hd, b = gql("UserTweets", {"userId": uid, "count": 20, "includePromotedContent": False, "withVoice": True})
        ds = [d for d in dates_from(b, uid) if d.year > 2005]
        recent = [d for d in ds if NOW - d < timedelta(days=14)]
        n14 = len(recent); newest = max(ds).strftime("%m-%d %H:%M") if ds else "-"
        inv = f"fil {st}, {len(ds)} dates, {n14} de moins de 14 j, plus récent {newest}"
        if st == 200 and ds: recap["invite_ok"] += 1
        if n14 >= 3: recap["invite_chrono"] += 1
    fn, essais = fx(u)
    if fn: recap["fx_ok"] += 1
    if not fn and n14 < 3: recap["aucun"].append(u)
    print(f"{u:16} | invité : {inv} | FxTwitter : {fn} posts ({essais} essai(s))", flush=True)
    time.sleep(2)
print("\nBILAN sur", len(COMPTES), "comptes :", json.dumps(recap, ensure_ascii=False), "| jetons créés :", state["tokens"])
