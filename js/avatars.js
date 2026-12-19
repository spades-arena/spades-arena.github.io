/**
 * Spades Arena - Avatars
 * 8 Arena avatars (realistic portraits in assets/avatars, embedded by the bundler; a metal emblem if a picture is
 * missing), the player's own photo ('photo') and other players' uploaded photos ('photo:<userId>:<version>').
 * The old Spades Royale entries below are retired and only listed so old ids are recognised.
 */
(function (root) {
  const SH = (root.SpadesHadzz = root.SpadesHadzz || {});

  const AVATARS = [
    // 5 Free Avatars (everyone owns these)
    // THE ARENA SHOP — realistic portrait avatars (images in assets/avatars, embedded by the bundler)
    { id: 'av_panther', name: 'Black Panther', tier: 'free', price: 0, image: 'assets/avatars/av_panther.webp', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_champion', name: 'The Champion', tier: 'arena', price: 100, image: 'assets/avatars/av_champion.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_strategist', name: 'The Strategist', tier: 'arena', price: 200, image: 'assets/avatars/av_strategist.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_veteran', name: 'The Veteran', tier: 'arena', price: 300, image: 'assets/avatars/av_veteran.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_ace', name: 'The Ace', tier: 'arena', price: 450, image: 'assets/avatars/av_ace.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_phantom', name: 'The Phantom', tier: 'arena', price: 650, image: 'assets/avatars/av_phantom.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_elite', name: 'The Elite', tier: 'arena', price: 900, image: 'assets/avatars/av_elite.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'av_legend', name: 'The Arena Legend', tier: 'arena', price: 1500, image: 'assets/avatars/av_legend.jpg', bg: '#050706', fg: '#2bff88', icon: 'spade_crown', arena: true },
    { id: 'free_ace', name: 'Ace Spade', tier: 'free', price: 0, bg: '#133a27', fg: '#f0c36d', icon: 'spade_crown' },
    { id: 'free_knight', name: 'Royal Knight', tier: 'free', price: 0, bg: '#1e3545', fg: '#82c8f7', icon: 'shield' },
    { id: 'free_velvet', name: 'Emerald Fox', tier: 'free', price: 0, bg: '#1b4d34', fg: '#76e0a8', icon: 'fox' },
    { id: 'free_shadow', name: 'Night Owl', tier: 'free', price: 0, bg: '#262338', fg: '#c3b5ff', icon: 'owl' },
    { id: 'free_wave', name: 'Shark Bite', tier: 'free', price: 0, bg: '#113c4a', fg: '#56cfe1', icon: 'wave' },

    // 10 Classic Avatars (30 🦁 each in the Shop)
    { id: 'free_lucky', name: 'Clover Pip', tier: 'classic', price: 30, bg: '#1d4528', fg: '#a5e876', icon: 'clover' },
    { id: 'free_blaze', name: 'Ruby Heart', tier: 'classic', price: 30, bg: '#4a1c24', fg: '#ff8598', icon: 'heart' },
    { id: 'free_frost', name: 'Diamond Cut', tier: 'classic', price: 30, bg: '#183c4e', fg: '#7ce8ff', icon: 'diamond' },
    { id: 'free_sun', name: 'Sun Burst', tier: 'classic', price: 30, bg: '#4a3514', fg: '#ffd166', icon: 'sun' },
    { id: 'free_bolt', name: 'Quick Trick', tier: 'classic', price: 30, bg: '#3b2d14', fg: '#ffbe0b', icon: 'bolt' },
    { id: 'free_panda', name: 'Pip Panda', tier: 'classic', price: 30, bg: '#1f3b2c', fg: '#f8fafc', icon: 'panda' },
    { id: 'free_penguin', name: 'Tux Trick', tier: 'classic', price: 30, bg: '#123049', fg: '#0f172a', icon: 'penguin' },
    { id: 'free_bunny', name: 'Lucky Bunny', tier: 'classic', price: 30, bg: '#3a1f3d', fg: '#f5d0fe', icon: 'bunny' },
    { id: 'free_frog', name: 'Ribbit Royal', tier: 'classic', price: 30, bg: '#123d22', fg: '#4ade80', icon: 'frog' },
    { id: 'free_bear', name: 'Bid Bear', tier: 'classic', price: 30, bg: '#3a2414', fg: '#c08552', icon: 'bear' },

    // 5 Locked Legendary Avatars (60, 70, 80, 90, 100 coins)
    { id: 'leg_monarch', name: 'Sovereign Spade', tier: 'legendary', price: 60, bg: '#2b1908', fg: '#ffd700', icon: 'monarch' },
    { id: 'leg_oracle', name: 'Nil Seer', tier: 'legendary', price: 70, bg: '#1f1135', fg: '#e0aaff', icon: 'oracle' },
    { id: 'leg_dragon', name: 'Jade Wyrm', tier: 'legendary', price: 80, bg: '#0b3824', fg: '#52f2b8', icon: 'wyrm' },
    { id: 'leg_phoenix', name: 'Solar Phoenix', tier: 'legendary', price: 90, bg: '#421212', fg: '#ff9e00', icon: 'phoenix' },
    { id: 'leg_grandmaster', name: 'Hadzz Immortal', tier: 'legendary', price: 100, bg: '#0f172a', fg: '#f8fafc', icon: 'immortal' },

    // 8 Mythic Avatars (150 – 1000 coins)
    { id: 'myth_astro', name: 'Galaxy Astronaut', tier: 'mythic', price: 150, bg: '#0b1033', fg: '#e2e8f0', icon: 'astronaut' },
    { id: 'myth_ninja', name: 'Shadow Ninja', tier: 'mythic', price: 200, bg: '#14161f', fg: '#ef4444', icon: 'ninja' },
    { id: 'myth_robot', name: 'Cyber Bot', tier: 'mythic', price: 250, bg: '#062a33', fg: '#22d3ee', icon: 'robot' },
    { id: 'myth_tiger', name: 'Neon Tiger', tier: 'mythic', price: 300, bg: '#2a1204', fg: '#fb923c', icon: 'tiger' },
    { id: 'myth_king', name: 'Diamond King', tier: 'mythic', price: 400, bg: '#1a0b2e', fg: '#facc15', icon: 'diamond_king' },
    { id: 'myth_lion', name: 'Golden Coin', tier: 'mythic', price: 500, bg: '#2b1a03', fg: '#fbbf24', icon: 'lion' },
    { id: 'myth_wizard', name: 'Arcane Wizard', tier: 'mythic', price: 750, bg: '#12083a', fg: '#a78bfa', icon: 'wizard' },
    { id: 'myth_cat', name: 'Hadzz Cat in a Hat', tier: 'mythic', price: 1000, bg: '#05301c', fg: '#f4a259', icon: 'cat_hat' },

    // 6 Diamond Avatars — bought with 💎 Diamonds (earned daily & from game-win streaks)
    { id: 'dia_icedragon', name: 'Ice Dragon', tier: 'diamond', currency: 'diamonds', price: 5, bg: '#06243a', fg: '#7dd3fc', icon: 'ice_dragon' },
    { id: 'dia_pharaoh', name: 'Golden Pharaoh', tier: 'diamond', currency: 'diamonds', price: 8, bg: '#1b1405', fg: '#facc15', icon: 'pharaoh' },
    { id: 'dia_samurai', name: 'Crimson Samurai', tier: 'diamond', currency: 'diamonds', price: 12, bg: '#220808', fg: '#ef4444', icon: 'samurai' },
    { id: 'dia_wolf', name: 'Galaxy Wolf', tier: 'diamond', currency: 'diamonds', price: 16, bg: '#0d0b2a', fg: '#a5b4fc', icon: 'galaxy_wolf' },
    { id: 'dia_panther', name: 'Royal Panther', tier: 'diamond', currency: 'diamonds', price: 20, bg: '#070707', fg: '#c084fc', icon: 'panther' },
    { id: 'dia_lionking', name: 'Lion King Royale', tier: 'diamond', currency: 'diamonds', price: 25, bg: '#120c02', fg: '#fbbf24', icon: 'lion_king' }
  ];

  let renderCount = 0;

  /**
   * Arena shop avatars: premium metal emblems (no cartoon faces) — gold & emerald on matte black.
   */
  const EMBLEM_RIM = {
    av_champion: 'emerald', av_strategist: 'emerald', av_veteran: 'emerald', av_ace: 'emerald',
    av_phantom: 'silver', av_elite: 'silver', av_legend: 'gold', av_panther: 'emerald'
  };
  const SPADE = (cx, cy, k) => {
    // A spade centred on (cx, cy), k = scale (1 ≈ 18px tall)
    const p = (x, y) => `${(cx + x * k).toFixed(2)} ${(cy + y * k).toFixed(2)}`;
    return `M${p(0, -10)} C${p(-5, -5)} ${p(-9, -2)} ${p(-9, 2)} C${p(-9, 5)} ${p(-6.5, 6.5)} ${p(-4, 6)} C${p(-2.8, 5.7)} ${p(-1.7, 5)} ${p(-1, 4)} L${p(-2.5, 9)} L${p(2.5, 9)} L${p(1, 4)} C${p(1.7, 5)} ${p(2.8, 5.7)} ${p(4, 6)} C${p(6.5, 6.5)} ${p(9, 5)} ${p(9, 2)} C${p(9, -2)} ${p(5, -5)} ${p(0, -10)} Z`;
  };
  function laurel(u, side, from, to, n, r = 22) {
    // Leaves along an arc around the centre; side = -1 left, 1 right
    let out = '';
    for (let i = 0; i < n; i++) {
      const a = (from + (to - from) * (i / (n - 1))) * Math.PI / 180;
      const x = 32 + side * Math.sin(a) * r;
      const y = 32 + Math.cos(a) * r;
      const rot = side * (-(from + (to - from) * (i / (n - 1)))) + (side < 0 ? 35 : -35);
      out += `<ellipse cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" rx="3.4" ry="1.5" fill="url(#${u}g)" transform="rotate(${rot.toFixed(1)} ${x.toFixed(2)} ${y.toFixed(2)})"/>`;
    }
    return out;
  }

  function emblemGlyph(id, u) {
    const G = `url(#${u}g)`, E = `url(#${u}e)`, S = `url(#${u}s)`;
    switch (id) {
      case 'av_champion': // trophy in a laurel wreath
        return `${laurel(u, -1, 25, 150, 6)}${laurel(u, 1, 25, 150, 6)}
          <path d="M23 15 H41 V23 C41 29.5 37 33.5 32 33.5 C27 33.5 23 29.5 23 23 Z" fill="${G}"/>
          <path d="M23 18 H18.5 C18.5 24 20.5 27 24 27.5 M41 18 H45.5 C45.5 24 43.5 27 40 27.5" stroke="${G}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          <rect x="30.2" y="33.3" width="3.6" height="6" fill="${G}"/>
          <rect x="25.5" y="39" width="13" height="3.2" rx="1" fill="${G}"/>
          <rect x="23.5" y="42.2" width="17" height="4" rx="1.2" fill="${G}"/>
          <path d="M32 18.5 L33.4 21.6 L36.8 22 L34.2 24.2 L35 27.5 L32 25.8 L29 27.5 L29.8 24.2 L27.2 22 L30.6 21.6 Z" fill="${E}"/>
          <path d="M25 17 H27 V24 C27 26 28 28 29 29" stroke="rgba(255,255,255,0.45)" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
      case 'av_strategist': // chess knight
        return `<path d="M21 52 H43 V48.5 C43 47 42 46 40.5 46 H23.5 C22 46 21 47 21 48.5 Z" fill="${G}"/>
          <path d="M24.5 46 C24 40 26.5 36 30 32.5 C28 32 25.5 33 23.5 34.5 L20.5 35.5 C18.6 36 17.2 34.3 18 32.6 L21.5 25 C23 21.5 25.5 18.5 28.5 16.8 L28 12 L31.5 15.6 C38.5 15.2 44 20.5 44.5 28.5 C45 35.5 42 40.5 40 46 Z" fill="${S}"/>
          <path d="M31.5 15.6 C37 16.5 41 21 41.5 27 C42 33 39.5 38.5 37.5 46" stroke="${G}" stroke-width="1.6" fill="none" stroke-linecap="round"/>
          <ellipse cx="27.3" cy="22.5" rx="1.6" ry="1.2" fill="${E}"/>
          <path d="M19.8 33 L22 32.4" stroke="#0b0f0d" stroke-width="1.2" stroke-linecap="round"/>`;
      case 'av_veteran': // crossed swords behind a ranked shield
        return `<g stroke-linecap="round">
            <line x1="13" y1="12" x2="43" y2="42" stroke="${S}" stroke-width="3"/>
            <line x1="40" y1="45.5" x2="46.5" y2="39" stroke="${G}" stroke-width="3"/>
            <line x1="44" y1="43" x2="49.5" y2="48.5" stroke="#6b4a12" stroke-width="3"/>
            <line x1="51" y1="12" x2="21" y2="42" stroke="${S}" stroke-width="3"/>
            <line x1="24" y1="45.5" x2="17.5" y2="39" stroke="${G}" stroke-width="3"/>
            <line x1="20" y1="43" x2="14.5" y2="48.5" stroke="#6b4a12" stroke-width="3"/>
          </g>
          <circle cx="50.5" cy="49.5" r="2" fill="${G}"/><circle cx="13.5" cy="49.5" r="2" fill="${G}"/>
          <path d="M32 16 L44 20.5 V31 C44 39.5 38.5 45 32 48.5 C25.5 45 20 39.5 20 31 V20.5 Z" fill="${E}" stroke="${G}" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M25.5 27 L32 31 L38.5 27 M25.5 32.5 L32 36.5 L38.5 32.5 M25.5 38 L32 42 L38.5 38" stroke="${G}" stroke-width="2.1" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
          <path d="M23 22.5 L32 19.2" stroke="rgba(255,255,255,0.4)" stroke-width="1.1" stroke-linecap="round"/>`;
      case 'av_ace': // the ace of spades
        return `<rect x="22" y="13" width="25" height="36" rx="3" fill="#0a2a1a" stroke="${E}" stroke-width="1.2" transform="rotate(12 34.5 31)"/>
          <g transform="rotate(-7 31 32)">
            <rect x="18.5" y="13" width="25" height="37" rx="3" fill="#0c100e" stroke="${G}" stroke-width="1.6"/>
            <rect x="20.8" y="15.3" width="20.4" height="32.4" rx="2" fill="none" stroke="${G}" stroke-width="0.5" opacity="0.6"/>
            <path d="${SPADE(31, 31, 0.95)}" fill="${G}"/>
            <text x="22.2" y="22" font-family="Georgia, 'Times New Roman', serif" font-size="6.5" font-weight="700" fill="${G}">A</text>
            <text x="39.8" y="42" font-family="Georgia, 'Times New Roman', serif" font-size="6.5" font-weight="700" fill="${G}" transform="rotate(180 38 40)">A</text>
          </g>`;
      case 'av_phantom': // faceless hood with glowing eyes
        return `<path d="M32 10.5 C21 10.5 15 19.5 15 30.5 C15 40 17.5 46.5 13.5 54 H50.5 C46.5 46.5 49 40 49 30.5 C49 19.5 43 10.5 32 10.5 Z" fill="url(#${u}h)" stroke="${S}" stroke-width="0.9"/>
          <path d="M32 15 C25 15 21.5 22 21.5 30 C21.5 38 26 44.5 32 46.5 C38 44.5 42.5 38 42.5 30 C42.5 22 39 15 32 15 Z" fill="#020303"/>
          <ellipse cx="27.6" cy="31" rx="3.8" ry="2.2" fill="#2bff88" opacity="0.25"/><ellipse cx="36.4" cy="31" rx="3.8" ry="2.2" fill="#2bff88" opacity="0.25"/>
          <path d="M25 31.6 Q27.6 29.4 30.3 30.8 Q27.8 32.6 25 31.6 Z" fill="#5dffa6"/><path d="M39 31.6 Q36.4 29.4 33.7 30.8 Q36.2 32.6 39 31.6 Z" fill="#5dffa6"/>
          <path d="M32 49 L34.2 51.5 L32 54 L29.8 51.5 Z" fill="${G}"/>`;
      case 'av_elite': // winged diamond crest
        return `<path d="M23 25 C16 23 10.5 18 9 12 C13 15.5 17 17 21 17.5 C16.5 15 13.5 11.5 13 8 C17 11.5 21 13.5 25 14.5 Z" fill="${G}"/>
          <path d="M23 29 C16 29 11 26 8.5 21 C13 23.5 17 24.5 21.5 24.2 Z" fill="${G}" opacity="0.85"/>
          <path d="M41 25 C48 23 53.5 18 55 12 C51 15.5 47 17 43 17.5 C47.5 15 50.5 11.5 51 8 C47 11.5 43 13.5 39 14.5 Z" fill="${G}"/>
          <path d="M41 29 C48 29 53 26 55.5 21 C51 23.5 47 24.5 42.5 24.2 Z" fill="${G}" opacity="0.85"/>
          <polygon points="23,22 27.5,15.5 36.5,15.5 41,22 32,47" fill="${E}"/>
          <polygon points="23,22 41,22 32,47" fill="#0a7a3e" opacity="0.55"/>
          <polygon points="27.5,15.5 32,22 36.5,15.5" fill="rgba(255,255,255,0.45)"/>
          <path d="M23 22 H41 M27.5 15.5 L32 22 L36.5 15.5 M32 22 V47 M27 22 L32 47 L37 22" stroke="${G}" stroke-width="0.7" fill="none" opacity="0.9"/>
          <polygon points="23,22 27.5,15.5 36.5,15.5 41,22 32,47" fill="none" stroke="${G}" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M32 50 L33 52 L35 52.3 L33.5 53.6 L34 55.6 L32 54.6 L30 55.6 L30.5 53.6 L29 52.3 L31 52 Z" fill="${G}"/>`;
      case 'av_legend': { // crowned spade in a sunburst
        let rays = '';
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          rays += `<line x1="${(32 + Math.cos(a) * 15).toFixed(1)}" y1="${(34 + Math.sin(a) * 15).toFixed(1)}" x2="${(32 + Math.cos(a) * 27).toFixed(1)}" y2="${(34 + Math.sin(a) * 27).toFixed(1)}" stroke="${G}" stroke-width="${i % 2 ? 0.6 : 1.2}" opacity="0.45"/>`;
        }
        return `${rays}
          <path d="${SPADE(32, 36, 1.08)}" fill="${G}" stroke="#7a5a0c" stroke-width="0.6"/>
          <path d="${SPADE(32, 36.6, 0.5)}" fill="${E}"/>
          <path d="M20 22 L22.5 10.5 L27.5 16.5 L32 8 L36.5 16.5 L41.5 10.5 L44 22 Z" fill="${G}" stroke="#7a5a0c" stroke-width="0.6" stroke-linejoin="round"/>
          <rect x="20" y="21.5" width="24" height="3.4" rx="1" fill="${G}" stroke="#7a5a0c" stroke-width="0.5"/>
          <circle cx="22.5" cy="10.5" r="1.5" fill="${E}"/><circle cx="32" cy="8" r="1.8" fill="${E}"/><circle cx="41.5" cy="10.5" r="1.5" fill="${E}"/>
          <circle cx="26" cy="23.2" r="0.9" fill="#0b0f0d"/><circle cx="32" cy="23.2" r="0.9" fill="#0b0f0d"/><circle cx="38" cy="23.2" r="0.9" fill="#0b0f0d"/>`;
      }
      default: // av_panther without its picture: a crowned spade
        return `<path d="${SPADE(32, 36, 1.05)}" fill="${E}"/>
          <path d="M23 23 L25 14.5 L29 19 L32 12 L35 19 L39 14.5 L41 23 Z" fill="${G}"/>`;
    }
  }

  function renderEmblem(avatarId, size) {
    const u = `em${(renderCount = (renderCount + 1) % 1e9)}`;
    const rimKind = EMBLEM_RIM[avatarId] || 'emerald';
    const rim = rimKind === 'gold' ? ['#fff3c4', '#d4af37', '#7a5a0c'] : rimKind === 'silver' ? ['#ffffff', '#b8c2cc', '#4b5563'] : ['#b9ffd8', '#12b85f', '#05391e'];
    return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <radialGradient id="${u}bg" cx="50%" cy="38%" r="68%"><stop offset="0%" stop-color="#16241c"/><stop offset="60%" stop-color="#0a110d"/><stop offset="100%" stop-color="#030504"/></radialGradient>
        <linearGradient id="${u}g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0%" stop-color="#fff3c4"/><stop offset="35%" stop-color="#f2c94c"/><stop offset="70%" stop-color="#b8861b"/><stop offset="100%" stop-color="#f0d27a"/></linearGradient>
        <linearGradient id="${u}e" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0%" stop-color="#9dffc9"/><stop offset="45%" stop-color="#19c46a"/><stop offset="100%" stop-color="#05502a"/></linearGradient>
        <linearGradient id="${u}s" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="45%" stop-color="#c9d1d9"/><stop offset="100%" stop-color="#5b6470"/></linearGradient>
        <linearGradient id="${u}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2a332e"/><stop offset="100%" stop-color="#060807"/></linearGradient>
        <linearGradient id="${u}rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${rim[0]}"/><stop offset="50%" stop-color="${rim[1]}"/><stop offset="100%" stop-color="${rim[2]}"/></linearGradient>
      </defs>
      <circle cx="32" cy="32" r="30" fill="url(#${u}bg)"/>
      <circle cx="32" cy="32" r="26.5" fill="none" stroke="url(#${u}rim)" stroke-width="0.6" opacity="0.55"/>
      <g style="filter: drop-shadow(0 1.5px 1.6px rgba(0,0,0,0.6))">${emblemGlyph(avatarId, u)}</g>
      <path d="M12 22 A22 22 0 0 1 52 22 A30 18 0 0 0 12 22 Z" fill="#ffffff" opacity="0.06"/>
      <circle cx="32" cy="32" r="30" fill="none" stroke="url(#${u}rim)" stroke-width="${rimKind === 'gold' ? 3.4 : 2.8}"/>
    </svg>`;
  }

  // Old Spades Royale avatars are retired: not sold, not owned, not equippable. Anyone still showing one
  // (old accounts, old apps) is drawn as the Black Panther instead of the old cartoon art.
  AVATARS.forEach(a => { if (!a.arena) { a.legacy = true; if (a.tier === 'free') a.tier = 'legacy_free'; } });

  const AVATAR_BY_ID = new Map(AVATARS.map(a => [a.id, a]));
  function renderImageAvatar(av, size) {
    if (!av || !av.image || !/^data:image\/(webp|jpeg);base64,/.test(av.image)) return null; // only when the picture is embedded
    return `<img class="avatar-photo avatar-portrait" src="${av.image}" width="${size}" height="${size}" alt="" draggable="false" style="width:${size}px;height:${size}px"/>`;
  }

  /** Arena avatars: the panther picture, or a metal emblem. Unknown / retired ids show the panther. */
  function renderArenaAvatar(avatarId, size) {
    let av = AVATAR_BY_ID.get(avatarId);
    if (!av || av.legacy) av = AVATAR_BY_ID.get('av_panther');
    return renderImageAvatar(av, size) || renderEmblem(av.id, size);
  }

  // ---------------------------------------------------------------- profile photos
  // 'photo' = my own photo. 'photo:<userId>:<version>' = a player's uploaded photo, fetched from the server.
  const PHOTO_REF_RE = /^photo:(u_[a-f0-9]{12}):([a-z0-9]{1,12})$/;
  const LOCAL_PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const isPhotoRef = (id) => PHOTO_REF_RE.test(String(id || ''));

  function photoImg(src, size, remote) {
    // Remote photos sit on top of the panther, so a missing picture (or a sleeping server) still shows an avatar
    if (!remote) return `<img class="avatar-photo" src="${src}" width="${size}" height="${size}" alt="" draggable="false" style="width:${size}px;height:${size}px"/>`;
    return `<span class="avatar-remote" style="width:${size}px;height:${size}px">${renderArenaAvatar('av_panther', size)}<img class="avatar-photo avatar-remote-img" src="${src}" width="${size}" height="${size}" alt="" draggable="false" loading="lazy" style="width:${size}px;height:${size}px"/></span>`;
  }

  function photoUrl(ref) {
    const m = PHOTO_REF_RE.exec(String(ref || ''));
    const base = SH.networkAdapter && SH.networkAdapter.httpBase ? SH.networkAdapter.httpBase() : '';
    if (!m || !base) return null;
    return `${base}/photo/${m[1]}?v=${m[2]}`;
  }

  function renderPhotoRef(ref, size) {
    const p = SH.store && SH.store.getProfile();
    if (p && p.photo && p.photoRef === ref && LOCAL_PHOTO_RE.test(p.photo)) return photoImg(p.photo, size, false); // it's me
    const url = photoUrl(ref);
    return url ? photoImg(url, size, true) : renderArenaAvatar('av_panther', size);
  }

  /** Any avatar id: arena avatar, 'photo' (mine) or a player's photo id. */
  function renderAvatar(avatarId, size = 56, photoUrlOverride = null) {
    if (avatarId === 'photo') {
      const p = SH.store && SH.store.getProfile();
      const url = photoUrlOverride || (p && p.photo);
      if (url && LOCAL_PHOTO_RE.test(url)) return photoImg(url, size, false);
      if (p && p.photoRef) return renderPhotoRef(p.photoRef, size);
      return renderArenaAvatar('av_panther', size);
    }
    if (isPhotoRef(avatarId)) return renderPhotoRef(avatarId, size);
    return renderArenaAvatar(avatarId, size);
  }

  // A remote photo that fails to load is removed, leaving the panther underneath
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('error', (e) => {
      const el = e.target;
      if (el && el.classList && el.classList.contains('avatar-remote-img')) el.remove();
    }, true);
  }

  SH.AVATARS = AVATARS;
  SH.isPhotoRef = isPhotoRef;
  SH.photoUrl = photoUrl;
  SH.renderAvatarSVG = renderAvatar; // photo-aware (all screens use this)
  // Other players: their own 'photo' never leaves their device (shown as the panther); uploaded photos show for everyone
  SH.renderAvatarArt = (id, size) => (id === 'photo' ? renderArenaAvatar('av_panther', size) : renderAvatar(id || 'av_panther', size));
})(typeof globalThis !== 'undefined' ? globalThis : window);
