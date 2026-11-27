"""Test temporaire : lecture X sans compte (jeton invité) depuis GitHub Actions."""
import json, re, time, urllib.request, urllib.parse, urllib.error

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA"
COMPTES = ["OpenAI", "karpathy", "sama", "ylecun", "AnthropicAI", "GoogleDeepMind", "huggingface"]

def req(url, headers=None, data=None, method=None):
    h = {"User-Agent": UA}
    h.update(headers or {})
    r = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=25) as resp:
            return resp.status, dict(resp.headers), resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, {}, repr(e)

# 1. Trouver les identifiants des requêtes GraphQL dans le code du site
st, _, html = req("https://x.com/")
print("page x.com :", st, len(html))
qids = {}
todo = re.findall(r'https://abs\.twimg\.com/[^"\'\s]+?\.js', html)
vus = set()
apis = set()
while todo and len(vus) < 80:
    u = todo.pop(0)
    if u in vus:
        continue
    vus.add(u)
    _, _, js = req(u)
    for qid, name in re.findall(r'queryId:\s*"([^"]+)",\s*operationName:\s*"([^"]+)"', js):
        qids[name] = qid
    for qid, name in re.findall(r'"([A-Za-z0-9_-]{20,24})/(UserByScreenName|UserTweets|SearchTimeline|TweetResultByRestId|UserTweetsAndReplies)"', js):
        qids[name] = qid
    for a in re.findall(r'["\'`](https?://[a-z.]*(?:x|twitter)\.com/[^"\'`\s]{0,80})', js):
        apis.add(a)
    for a in re.findall(r'["\'`](/(?:i/api|graphql|1\.1|2)/[^"\'`\s]{0,80})', js):
        apis.add(a)
    d = u.rsplit("/", 1)[0] + "/"
    for rel in re.findall(r'["\'`]((?:\./|/)?[A-Za-z0-9_./-]+?-[A-Za-z0-9_-]{6,}\.js)["\'`]', js):
        full = urllib.parse.urljoin(d, rel)
        if "twimg.com" in full and full not in vus:
            todo.append(full)
print("fichiers JS parcourus :", len(vus), sorted(x.split('/')[-1] for x in vus)[:20])
print("operations trouvées :", len(qids), sorted(qids)[:60])
print("adresses d'API vues :", sorted(apis)[:60])
# Secours : identifiants publiés par la bibliothèque libre twscrape (tenue à jour par sa communauté)
if not qids.get("UserTweets"):
    for path in ["twscrape/api.py", "twscrape/queue_client.py"]:
        _, _, py = req("https://raw.githubusercontent.com/vladkens/twscrape/main/" + path)
        for name, qid in re.findall(r'OP_(\w+)\s*=\s*"([A-Za-z0-9_-]+)/\w+"', py):
            qids.setdefault(name, qid)
    print("identifiants repris de twscrape :", {k: qids.get(k) for k in ["UserByScreenName", "UserTweets", "SearchTimeline"]})
for n in ["UserByScreenName", "UserTweets", "SearchTimeline", "TweetResultByRestId"]:
    print("  queryId", n, "=", qids.get(n))

# 2. Jeton invité
def jeton():
    st, hd, body = req("https://api.x.com/1.1/guest/activate.json",
                       {"Authorization": "Bearer " + BEARER}, data=b"", method="POST")
    print("activation jeton invité :", st, body[:200])
    try:
        return json.loads(body)["guest_token"]
    except Exception:
        return None

gt = jeton()
t0 = time.time()

FEATURES = {k: True for k in [
 "hidden_profile_subscriptions_enabled","rweb_tipjar_consumption_enabled","responsive_web_graphql_exclude_directive_enabled",
 "verified_phone_label_enabled","subscriptions_verification_info_is_identity_verified_enabled",
 "subscriptions_verification_info_verified_since_enabled","highlights_tweets_tab_ui_enabled",
 "responsive_web_twitter_article_notes_tab_enabled","subscriptions_feature_can_gift_premium",
 "creator_subscriptions_tweet_preview_api_enabled","responsive_web_graphql_skip_user_profile_image_extensions_enabled",
 "responsive_web_graphql_timeline_navigation_enabled","communities_web_enable_tweet_community_results_fetch",
 "c9s_tweet_anatomy_moderator_badge_enabled","articles_preview_enabled","responsive_web_edit_tweet_api_enabled",
 "graphql_is_translatable_rweb_tweet_is_translatable_enabled","view_counts_everywhere_api_enabled",
 "longform_notetweets_consumption_enabled","responsive_web_twitter_article_tweet_consumption_enabled",
 "tweet_awards_web_tipping_enabled","creator_subscriptions_quote_tweet_preview_enabled","freedom_of_speech_not_reach_fetch_enabled",
 "standardized_nudges_misinfo","tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled",
 "rweb_video_timestamps_enabled","longform_notetweets_rich_text_read_enabled","longform_notetweets_inline_media_enabled",
 "responsive_web_enhance_cards_enabled","premium_content_api_read_enabled","profile_label_improvements_pcf_label_in_post_enabled",
 "responsive_web_grok_analyze_post_followups_enabled","responsive_web_grok_share_attachment_enabled",
 "responsive_web_jetfuel_frame","responsive_web_grok_image_annotation_enabled","responsive_web_grok_analysis_button_from_backend",
 "responsive_web_grok_analyze_button_fetch_trends_enabled","responsive_web_grok_show_grok_translated_post",
 "responsive_web_grok_community_note_auto_translation_is_enabled","payments_enabled","rweb_xchat_enabled",
 "responsive_web_profile_redirect_enabled","responsive_web_grok_imagine_annotation_enabled"]}

def gql(name, variables):
    if not qids.get(name):
        return 0, {}, "queryId introuvable"
    url = f"https://api.x.com/graphql/{qids[name]}/{name}?" + urllib.parse.urlencode({
        "variables": json.dumps(variables), "features": json.dumps(FEATURES),
        "fieldToggles": json.dumps({"withArticlePlainText": False})})
    h = {"Authorization": "Bearer " + BEARER, "x-guest-token": gt or "", "x-twitter-active-user": "yes",
         "x-twitter-client-language": "en", "Content-Type": "application/json", "Referer": "https://x.com/"}
    return req(url, h)

ok = ko = 0
for c in COMPTES:
    st, hd, body = gql("UserByScreenName", {"screen_name": c})
    rl = hd.get("x-rate-limit-remaining"), hd.get("x-rate-limit-limit")
    uid = None
    try:
        uid = json.loads(body)["data"]["user"]["result"]["rest_id"]
    except Exception:
        pass
    print(f"\n[{c}] UserByScreenName {st} limite restante/max={rl} id={uid} {'' if uid else body[:300]}")
    if not uid:
        ko += 1; continue
    st, hd, body = gql("UserTweets", {"userId": uid, "count": 20, "includePromotedContent": False,
                                      "withQuickPromoteEligibilityTweetFields": False, "withVoice": True})
    rl = hd.get("x-rate-limit-remaining"), hd.get("x-rate-limit-limit"), hd.get("x-rate-limit-reset")
    tweets = []
    for m in re.finditer(r'"legacy":\{"bookmark_count":\d+.*?"created_at":"([^"]+)".*?"favorite_count":(\d+).*?"retweet_count":(\d+)', body):
        tweets.append(m.groups())
    views = re.findall(r'"views":\{"count":"(\d+)"', body)
    print(f"[{c}] UserTweets {st} limite={rl} posts={len(tweets)} vues_trouvees={len(views)}")
    for t in tweets[:4]:
        print("   ", t)
    if st == 200 and tweets:
        ok += 1
    else:
        ko += 1
        print("   corps :", body[:300])

st, hd, body = gql("SearchTimeline", {"rawQuery": "openai lang:en", "count": 20, "querySource": "typed_query", "product": "Latest"})
print("\nRecherche sans compte :", st, body[:200])
print(f"\nBILAN comptes OK={ok} KO={ko} ; jeton utilisé {int(time.time()-t0)} s")
if ok:
    time.sleep(120)
    st, hd, body = gql("UserByScreenName", {"screen_name": "OpenAI"})
    print("Même jeton 2 min plus tard :", st, hd.get("x-rate-limit-remaining"))
