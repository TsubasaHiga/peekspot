// A YouTube page that imitates hover previews.
// starts / ends count previews that began and ended. noPreview imitates a broken YouTube
const card = (i: number) =>
  `<ytd-rich-item-renderer><yt-lockup-view-model id="c${i}"><div class="ytLockupViewModelHost"><a href="#"><yt-thumbnail-view-model><img></yt-thumbnail-view-model></a><h3>Title ${i}</h3></div></yt-lockup-view-model></ytd-rich-item-renderer>`

const home = `<!doctype html><meta charset=utf8><style>body{margin:0;height:3000px}ytd-app{display:grid;grid-template-columns:repeat(3,320px);gap:20px;padding:40px}yt-lockup-view-model,yt-thumbnail-view-model,a{display:block}yt-thumbnail-view-model{height:180px;background:#58a}img{width:100%;height:100%;display:block}ytd-video-preview{position:absolute;background:#a33;display:block;width:0;height:0}</style>
<ytd-app>${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(card).join("")}</ytd-app><ytd-video-preview></ytd-video-preview>
<script>window.starts=0;window.ends=0;window.moves=0;document.addEventListener('mousemove',()=>moves++);
const p=document.querySelector('ytd-video-preview');let cur=null,tm;
const end=()=>{clearTimeout(tm);if(p.offsetWidth)ends++;p.style.width=p.style.height='0';cur=null};
for(const c of document.querySelectorAll('yt-lockup-view-model')){c.addEventListener('mouseenter',()=>{if(cur===c)return;cur=c;clearTimeout(tm);tm=setTimeout(()=>{if(window.noPreview||!c.matches(':hover'))return;const r=c.querySelector('yt-thumbnail-view-model').getBoundingClientRect();Object.assign(p.style,{left:r.x+scrollX+'px',top:r.y+scrollY+'px',width:r.width+'px',height:r.height+'px'});starts++},100)});
c.addEventListener('mouseleave',e=>{if(!p.contains(e.relatedTarget))end()})}
p.addEventListener('mouseleave',e=>{if(!cur||!cur.contains(e.relatedTarget))end()})</script>`

// A channel's Videos tab. Hovering shows the buttons and an animated image together
const channel = home.replace(
  "</script>",
  `;window.noPreview=true;for(const h of document.querySelectorAll('.ytLockupViewModelHost')){const t=h.querySelector('yt-thumbnail-view-model');t.style.position='relative';h.addEventListener('mouseover',()=>{if(!t.querySelector('button'))t.insertAdjacentHTML('beforeend','<animated-thumbnail-overlay-view-model style="position:absolute;inset:0;background:#a33"></animated-thumbnail-overlay-view-model><button style="position:absolute;right:4px;top:4px;width:30px;height:30px" onclick="window.saved=1"></button>')});h.addEventListener('mouseleave',()=>t.querySelectorAll('button,animated-thumbnail-overlay-view-model').forEach(e=>e.remove()))}</script>`,
)

// Old-style card. Events on the card show the buttons, events inside it start the preview
const oldCards = home
  .replaceAll("querySelectorAll('yt-lockup-view-model')", "querySelectorAll('#dismissible')")
  .replaceAll("yt-lockup-view-model", "ytd-video-renderer")
  .replaceAll("yt-thumbnail-view-model", "ytd-thumbnail")
  .replaceAll('class="ytLockupViewModelHost"', 'id="dismissible"')
  .replace(
    "</script>",
    `;for(const c of document.querySelectorAll('ytd-video-renderer')){c.addEventListener('mouseenter',()=>{if(!c.querySelector('button'))c.querySelector('h3').insertAdjacentHTML('beforeend','<button>Watch later</button>')});c.addEventListener('mouseleave',()=>c.querySelector('button')?.remove())}</script>`,
  )

const shorts = (page: string) =>
  home
    .replaceAll("yt-lockup-view-model", "ytm-shorts-lockup-view-model")
    .replaceAll("height:180px", "height:480px")
    .replace("<ytd-app>", `<ytd-app>${page}`)

const PAGES: Record<string, string> = {
  "/@channel/videos": channel,
  "/hashtag/old": oldCards,
  "/results": shorts("<ytd-search style='display:contents'>"),
  "/@channel/shorts": shorts("<ytd-browse page-subtype=channels style='display:contents'>"),
}

export const mockPage = (url: string) => PAGES[new URL(url).pathname] ?? home
