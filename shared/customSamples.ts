// Ready-to-paste example custom modes shown in the Custom Game Studio.

export const SAMPLE_STAR_RUSH = `// Star Rush — a complete 2D custom mode (free-for-all).
// Collect glowing stars, shove rivals, and spend your super to vacuum nearby stars.
function spawnStar(ctx) {
  var m = ctx.map;
  for (var t = 0; t < 40; t++) {
    var cx = 1 + Math.floor(Math.random() * (m.cols - 2));
    var cy = 1 + Math.floor(Math.random() * (m.rows - 2));
    if (m.walls[cy * m.cols + cx] !== 0) continue;
    ctx.spawnPickup({ x: (cx + 0.5) * m.tile, y: (cy + 0.5) * m.tile, kind: 'gem', sub: 'star' });
    return;
  }
}

defineMode({
  meta: {
    name: 'Star Rush',
    nameAr: 'سباق النجوم',
    engine: '2d',
    theme: 'vault',
    teams: false,
    speed: 4.6,
    target: 15,
    duration: 240,
    cols: 38,
    rows: 26,
    density: 0.12,
    accent: '#FFC857',
    accent2: '#4DC3FF',
    description: 'Collect glowing stars around the arena. Shove rivals to make them drop one, and activate your super to vacuum nearby stars.',
    descriptionAr: 'اجمع النجوم المتوهجة في الساحة. ادفع خصومك لإسقاط نجمة واستخدم قدرتك الخاصة لجذب النجوم القريبة.'
  },

  setup: function (ctx) {
    for (var i = 0; i < 10; i++) spawnStar(ctx);
    ctx.players.forEach(function (p) { p.state = { cd: 0, fastT: 0 }; });
    ctx.hud = { title: 'Star Rush', lines: ['First to 15 stars wins'] };
  },

  tick: function (ctx, dt) {
    var target = ctx.settings.target;
    ctx.players.forEach(function (p) {
      if (!p.alive) return;
      p.state.cd = Math.max(0, p.state.cd - dt);
      if (p.state.fastT > 0) {
        p.state.fastT -= dt;
        p.speedMul = 1.3;
      } else {
        p.speedMul = 1;
      }
      ctx.pickups.forEach(function (s) {
        if (Math.hypot(s.x - p.x, s.y - p.y) < 0.78) {
          ctx.removePickup(s.id);
          p.score += 1;
          ctx.fx('pickup', { x: s.x, y: s.y, player: p.id, color: '#FFD166' });
          if (p.score >= target) ctx.finish({ winnerId: p.id, reason: 'target' });
        }
      });
    });
    if (ctx.pickups.length < 10) spawnStar(ctx);
    var sorted = ctx.players.slice().sort(function (a, b) { return b.score - a.score; });
    ctx.hud = {
      title: 'Star Rush',
      lines: ['First to ' + target + ' stars wins'],
      scores: sorted.slice(0, 3).map(function (p) { return p.name + ': ' + p.score + ' ★'; })
    };
  },

  onAttack: function (ctx, p) {
    if (!p.alive || p.state.cd > 0) return;
    p.state.cd = 0.8;
    ctx.fx('swing', { x: p.x, y: p.y, z: p.z, player: p.id });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 1.95 && d > 0.01) {
        ctx.knock(q.id, dx / d * 7.5, dy / d * 7.5, { slide: 0.42, stun: 0.22 });
        ctx.fx('shove', { x: q.x, y: q.y, player: q.id });
        if (q.score > 0 && Math.random() < 0.35) {
          q.score -= 1;
          ctx.spawnPickup({ x: q.x, y: q.y, kind: 'gem', sub: 'star' });
        }
      }
    });
  },

  onSuper: function (ctx, p) {
    if (!p.alive || p.super < 100) return;
    p.super = 0;
    p.state.fastT = 2.6;
    ctx.fx('super', { x: p.x, y: p.y, player: p.id });
    ctx.fx('nova', { x: p.x, y: p.y, player: p.id, color: '#FFD166' });
    ctx.pickups.forEach(function (s) {
      if (Math.hypot(s.x - p.x, s.y - p.y) < 6.5) {
        ctx.removePickup(s.id);
        p.score += 1;
        ctx.fx('pickup', { x: s.x, y: s.y, player: p.id, color: '#FFD166' });
      }
    });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 3.6 && d > 0.01) ctx.knock(q.id, dx / d * 9, dy / d * 9, { slide: 0.45, stun: 0.25 });
    });
    if (p.score >= ctx.settings.target) ctx.finish({ winnerId: p.id, reason: 'target' });
  }
});
`;

export const SAMPLE_ZONE_CONTROL = `// Zone Control Lite — a complete 2D team custom mode with capturable zones.
defineMode({
  meta: {
    name: 'Zone Control Lite',
    nameAr: 'السيطرة على المناطق',
    engine: '2d',
    theme: 'neon',
    teams: true,
    speed: 4.6,
    target: 40,
    duration: 240,
    cols: 40,
    rows: 26,
    density: 0.12,
    accent: '#FF4FD8',
    accent2: '#4DC3FF',
    description: 'Three glowing zones, two teams. Stand in a zone to capture it, tag rivals to stall them, and hold the zones to earn points.',
    descriptionAr: 'ثلاث مناطق متوهجة وفريقان. قف داخل المنطقة لتحتلها، عطّل الخصوم باللمس، واحتفظ بالمناطق لتجمع النقاط.'
  },

  setup: function (ctx) {
    var m = ctx.map;
    ctx.zones = [
      { id: 'a', kind: 'zone', x: m.w * 0.5, y: m.h * 0.5, r: 2.4, color: '#FF4FD8', progress: 0, owner: -1 },
      { id: 'b', kind: 'zone', x: m.w * 0.28, y: m.h * 0.5, r: 2.2, color: '#4DC3FF', progress: 0, owner: -1 },
      { id: 'c', kind: 'zone', x: m.w * 0.72, y: m.h * 0.5, r: 2.2, color: '#FFC857', progress: 0, owner: -1 }
    ];
    ctx.players.forEach(function (p) { p.state = { cd: 0 }; });
    ctx.hud = { title: 'Zone Control', scores: [0, 0] };
  },

  tick: function (ctx, dt) {
    var scores = (ctx.hud && ctx.hud.scores) ? ctx.hud.scores.slice() : [0, 0];
    ctx.zones.forEach(function (z) {
      var c0 = 0, c1 = 0;
      ctx.players.forEach(function (p) {
        if (!p.alive) return;
        if (Math.hypot(p.x - z.x, p.y - z.y) <= z.r) {
          if (p.team === 0) c0++; else if (p.team === 1) c1++;
        }
      });
      var contested = c0 > 0 && c1 > 0;
      var present = c0 > 0 && c1 === 0 ? 0 : (c1 > 0 && c0 === 0 ? 1 : -1);
      if (present !== -1 && z.owner !== present) {
        z.progress = (z.progress || 0) + dt / 2.0;
        if (z.progress >= 1) {
          z.owner = present;
          z.progress = 1;
          ctx.fx('capture', { x: z.x, y: z.y, color: z.color });
        }
      } else if (present === -1 && z.owner === -1) {
        z.progress = Math.max(0, (z.progress || 0) - dt * 0.5);
      }
      if (z.owner === 0) z.color = '#2BE3A4';
      else if (z.owner === 1) z.color = '#FF5D73';
      if (z.owner !== -1 && !contested) scores[z.owner] += dt * 1.3;
    });
    ctx.players.forEach(function (p) {
      if (p.alive) p.state.cd = Math.max(0, p.state.cd - dt);
    });
    if (scores[0] >= ctx.settings.target) ctx.finish({ winnerTeam: 0, reason: 'target' });
    else if (scores[1] >= ctx.settings.target) ctx.finish({ winnerTeam: 1, reason: 'target' });
    ctx.hud = {
      title: 'Zone Control',
      scores: [Math.round(scores[0]), Math.round(scores[1])],
      lines: ['Hold zones to earn points']
    };
  },

  onAttack: function (ctx, p) {
    if (!p.alive || p.state.cd > 0) return;
    p.state.cd = 1.0;
    ctx.fx('swing', { x: p.x, y: p.y, z: p.z, player: p.id });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive || q.team === p.team) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 1.7 && d > 0.01) {
        ctx.knock(q.id, dx / d * 3.5, dy / d * 3.5, { stun: 0.9, slide: 0.2 });
        ctx.fx('tag', { x: q.x, y: q.y, player: q.id });
      }
    });
  },

  onSuper: function (ctx, p) {
    if (!p.alive || p.super < 100) return;
    p.super = 0;
    ctx.fx('nova', { x: p.x, y: p.y, player: p.id, color: '#ffffff' });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive || q.team === p.team) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 3.2 && d > 0.01) ctx.knock(q.id, dx / d * 8.5, dy / d * 8.5, { stun: 0.9, slide: 0.35 });
    });
  }
});
`;

export const SAMPLE_GEM_HUNT_3D = `// Gem Hunt 3D — a complete 3D free-for-all custom mode. Jump, dash, and shove rivals.
function spawnGem(ctx) {
  var m = ctx.map;
  for (var t = 0; t < 40; t++) {
    var cx = 1 + Math.floor(Math.random() * (m.cols - 2));
    var cy = 1 + Math.floor(Math.random() * (m.rows - 2));
    if (m.walls[cy * m.cols + cx] !== 0) continue;
    ctx.spawnPickup({ x: (cx + 0.5) * m.tile, y: (cy + 0.5) * m.tile, z: 0, kind: 'gem', sub: 'gem' });
    return;
  }
}

defineMode({
  meta: {
    name: 'Gem Hunt 3D',
    nameAr: 'صيد الجواهر',
    engine: '3d',
    theme: 'temple',
    teams: false,
    speed: 7.0,
    target: 12,
    duration: 240,
    cols: 20,
    rows: 20,
    density: 0.12,
    accent: '#2BE3A4',
    accent2: '#FFC857',
    description: 'A 3D treasure hunt. Collect glowing gems, shove rivals with a pop-up push, and use your super to pull in gems around you.',
    descriptionAr: 'رحلة بحث عن الكنز ثلاثية الأبعاد. اجمع الجواهر المتوهجة، ادفع خصومك بقفزة، واستخدم قدرتك الخاصة لجذب الجواهر من حولك.'
  },

  setup: function (ctx) {
    for (var i = 0; i < 9; i++) spawnGem(ctx);
    ctx.players.forEach(function (p) { p.state = { cd: 0 }; });
    ctx.hud = { title: 'Gem Hunt 3D', lines: ['First to 12 gems wins'] };
  },

  tick: function (ctx, dt) {
    var target = ctx.settings.target;
    ctx.players.forEach(function (p) {
      if (!p.alive) return;
      p.state.cd = Math.max(0, p.state.cd - dt);
      ctx.pickups.forEach(function (g) {
        if (p.z < 2.2 && Math.hypot(g.x - p.x, g.y - p.y) < 1.35) {
          ctx.removePickup(g.id);
          p.score += 1;
          ctx.fx('pickup', { x: g.x, y: g.y, z: 0.5, player: p.id, color: '#2BE3A4' });
          if (p.score >= target) ctx.finish({ winnerId: p.id, reason: 'target' });
        }
      });
    });
    if (ctx.pickups.length < 9) spawnGem(ctx);
    var sorted = ctx.players.slice().sort(function (a, b) { return b.score - a.score; });
    ctx.hud = {
      title: 'Gem Hunt 3D',
      lines: ['First to ' + target + ' gems wins'],
      scores: sorted.slice(0, 3).map(function (p) { return p.name + ': ' + p.score + ' ◆'; })
    };
  },

  onAttack: function (ctx, p) {
    if (!p.alive || p.state.cd > 0) return;
    p.state.cd = 0.9;
    ctx.fx('swing', { x: p.x, y: p.y, z: p.z, player: p.id });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 2.6 && d > 0.01) {
        ctx.knock(q.id, dx / d * 8, dy / d * 8, { slide: 0.35, stun: 0.25, pop: 3.4 });
        ctx.fx('shove', { x: q.x, y: q.y, z: q.z, player: q.id });
        if (q.score > 0 && Math.random() < 0.38) {
          q.score -= 1;
          ctx.spawnPickup({ x: q.x, y: q.y, z: 0, kind: 'gem', sub: 'gem' });
        }
      }
    });
  },

  onSuper: function (ctx, p) {
    if (!p.alive || p.super < 100) return;
    p.super = 0;
    ctx.fx('super', { x: p.x, y: p.y, z: p.z, player: p.id });
    ctx.fx('nova', { x: p.x, y: p.y, z: p.z, player: p.id, color: '#2BE3A4' });
    ctx.pickups.forEach(function (g) {
      if (Math.hypot(g.x - p.x, g.y - p.y) < 7.5) {
        ctx.removePickup(g.id);
        p.score += 1;
        ctx.fx('pickup', { x: g.x, y: g.y, z: 0.5, player: p.id, color: '#2BE3A4' });
      }
    });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 4.6 && d > 0.01) ctx.knock(q.id, dx / d * 10, dy / d * 10, { slide: 0.4, stun: 0.3, pop: 4.2 });
    });
    if (p.score >= ctx.settings.target) ctx.finish({ winnerId: p.id, reason: 'target' });
  }
});
`;

export const CUSTOM_SAMPLES: { id: string; titleEn: string; titleAr: string; engine: '2d' | '3d'; code: string }[] = [
  { id: 'star-rush', titleEn: 'Star Rush (2D)', titleAr: 'سباق النجوم (ثنائي)', engine: '2d', code: SAMPLE_STAR_RUSH },
  { id: 'zone-control', titleEn: 'Zone Control (2D teams)', titleAr: 'السيطرة على المناطق (فرق)', engine: '2d', code: SAMPLE_ZONE_CONTROL },
  { id: 'gem-hunt-3d', titleEn: 'Gem Hunt (3D)', titleAr: 'صيد الجواهر (ثلاثي)', engine: '3d', code: SAMPLE_GEM_HUNT_3D },
];
