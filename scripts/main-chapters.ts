// The game's own chapter for each main scene, from its scene list. Numbers in the
// ids don't say: d_main_01 holds chapters 0 and 1, and some after-stories sit a
// number below their chapter (d_main_24af_04 is Chapter 25).
export function mainChaptersFromList(list: any[]) {
  const out = new Map<string, { chapter: number; chapterStep: number }>();
  for (const c of list) {
    (c.sub_category_id?.scenes?.value ?? []).forEach((s: any, chapterStep: number) => {
      const gid = s.value?.scenario_group_id;
      if (gid) out.set(gid, { chapter: c.sub_category_id.value, chapterStep });
    });
  }
  return out;
}

// Scene ids in the order each archive list has them, which is the game's album order.
// Ids alone don't give it: an intermission plays between episodes (usually after 03),
// and event_ce006 alternates between its parts 2 and 3.
export function albumOrder(listBodies: string[]) {
  const lists = listBodies.map((body) => {
    const order = new Map<string, number>();
    for (const m of body.matchAll(/"scenario_group_id"\s*:\s*"([^"]+)"/g)) if (!order.has(m[1])) order.set(m[1], order.size);
    return order;
  });
  // one list has to know every scene of the event, or positions can't be compared
  return (scenes: string[], fallback: (a: string, b: string) => number) => {
    const order = lists.find((l) => scenes.every((s) => l.has(s)));
    return [...scenes].sort(order ? (a, b) => order.get(a)! - order.get(b)! : fallback);
  };
}
