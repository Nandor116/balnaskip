/*
 * BálnaSkip – shared transcript and trigger logic.
 *
 * This file deliberately has no browser APIs so it can run in the
 * background page, in a content script, and in the Node test suite.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BalnaCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TARGET_CHANNEL_ID = "UCJ1iwRdRH6GgT8l_oNd02ag";
  const TARGET_CHANNEL_HANDLE = "sulytalanbalna";
  const SEARCH_WINDOW_SECONDS = 300;
  const DEFAULT_SKIP_SECONDS = 5.5;
  const CHARACTERS_PER_SECOND = 12;

  // How far after the trigger the ad spot is searched for. The known spots
  // end 5-10 seconds after the trigger, so 15 seconds leaves some headroom.
  const AD_LOOKAHEAD_SECONDS = 15;
  // Two ad sentences may be separated by a markerless sentence (for example
  // a continuation line) at most this long apart.
  const AD_BRIDGE_GAP_SECONDS = 4;
  // If the ad ends in the middle of a cue, land just after the estimated end.
  const AD_END_PAD_SECONDS = 0.15;
  // If the next (content) cue starts a new cue, stop slightly before it.
  const AD_BOUNDARY_LEAD_SECONDS = 0.15;

  // Keywords that identify the sponsored ad spots the channel uses. They are
  // matched on normalized text (lowercase, no accents, no punctuation), so
  // small wording changes in a new campaign still count as the same ad.
  // Strong markers are brand names; generic markers are offer/shop wording.
  // A sentence counts as ad-like when it has a strong marker or at least two
  // generic markers, so ordinary content about a topic cannot trigger a skip.
  const AD_STRONG_PATTERNS = [
    /(?:^| )ipon/,
    /(?:^| )black friday(?: |$)/,
  ];
  const AD_GENERIC_PATTERNS = [
    /(?:^| )akcio/,
    /(?:^| )ajanlat/,
    /(?:^| )vasarl/,
    /(?:^| )kozosseg/,
    /(?:^| )rendel(?:sz|j|d|jetek|junk|ni|nek|tek|tol|ned)(?: |$)/,
    /(?:^| )kupon/,
    /(?:^| )kedvezmen/,
    /(?:^| )szallit/,
    /(?:^| )torold(?: |$)/,
  ];

  const BALNA_EXACT = new Set(["balna", "balla", "bala", "bal"]);
  const BALNA_FUZZY_TARGET = "balna";
  const SULYTALAN_EXACT = new Set(["sulytalan", "sujtalan"]);
  const SULYTALAN_FUZZY_TARGET = "sulytalan";
  const TAIL_WORDS = new Set([
    "vagy",
    "fasz",
    "faszt",
    "faszom",
    "faszod",
    "faszos",
    "bassz",
    "bassza",
    "basszam",
    "geci",
    "kurva",
  ]);

  function stripAnnotations(value) {
    return String(value == null ? "" : value)
      .replace(/<[^>]*>/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[>]{2,}/g, " ")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizeText(value) {
    return stripAnnotations(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function decodeEntities(value) {
    const named = {
      amp: "&",
      apos: "'",
      gt: ">",
      lt: "<",
      nbsp: " ",
      quot: '"',
    };
    return String(value == null ? "" : value).replace(
      /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
      function (match, entity) {
        if (entity[0] === "#") {
          const isHex = entity[1] && entity[1].toLowerCase() === "x";
          const codePoint = parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
          if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
            try {
              return String.fromCodePoint(codePoint);
            } catch (error) {
              return match;
            }
          }
          return match;
        }
        const replacement = named[entity.toLowerCase()];
        return Object.prototype.hasOwnProperty.call(named, entity.toLowerCase())
          ? replacement
          : match;
      }
    );
  }

  function parseAttributes(raw) {
    const attributes = {};
    const regex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = regex.exec(raw))) {
      attributes[match[1]] = match[2];
    }
    return attributes;
  }

  function cleanCaptionText(value) {
    return decodeEntities(String(value == null ? "" : value).replace(/<[^>]*>/g, " "))
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseJsonTranscript(data) {
    const events = Array.isArray(data && data.events) ? data.events : [];
    const cues = [];
    let position = 0;
    for (const event of events) {
      if (!event || !Array.isArray(event.segs)) {
        continue;
      }
      const text = event.segs
        .map(function (segment) {
          return segment && typeof segment.utf8 === "string" ? segment.utf8 : "";
        })
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) {
        continue;
      }
      const start = Number(event.tStartMs) / 1000;
      if (!Number.isFinite(start)) {
        continue;
      }
      const duration = Number(event.dDurationMs) / 1000;
      cues.push({
        start: start,
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0.01,
        text: text,
        order: position++,
      });
    }
    return cues;
  }

  function parseSrv3Transcript(xml) {
    const cues = [];
    const paragraphRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let paragraph;
    let order = 0;
    while ((paragraph = paragraphRegex.exec(xml))) {
      const attributes = parseAttributes(paragraph[1]);
      if (attributes.t == null) {
        continue;
      }
      const start = Number(attributes.t) / 1000;
      const duration = attributes.d == null ? 0.01 : Number(attributes.d) / 1000;
      if (!Number.isFinite(start)) {
        continue;
      }
      const segmentRegex = /<s\b[^>]*>([\s\S]*?)<\/s>/gi;
      let segment;
      let text = "";
      while ((segment = segmentRegex.exec(paragraph[2]))) {
        text += segment[1];
      }
      if (!text.trim()) {
        text = paragraph[2];
      }
      text = cleanCaptionText(text);
      if (!text) {
        continue;
      }
      cues.push({
        start: start,
        duration:
          Number.isFinite(duration) && duration > 0 ? duration : 0.01,
        text: text,
        order: order++,
      });
    }
    return cues;
  }

  function parseLegacyTranscript(xml) {
    const cues = [];
    const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    let element;
    let order = 0;
    while ((element = textRegex.exec(xml))) {
      const attributes = parseAttributes(element[1]);
      const start = Number(attributes.start);
      const duration = attributes.dur == null ? 0.01 : Number(attributes.dur);
      if (!Number.isFinite(start)) {
        continue;
      }
      const text = cleanCaptionText(element[2]);
      if (!text) {
        continue;
      }
      cues.push({
        start: start,
        duration:
          Number.isFinite(duration) && duration > 0 ? duration : 0.01,
        text: text,
        order: order++,
      });
    }
    return cues;
  }

  function parseTimedText(raw) {
    const source = String(raw == null ? "" : raw).trim();
    if (!source) {
      return [];
    }
    if (source[0] === "{") {
      try {
        return parseJsonTranscript(JSON.parse(source));
      } catch (error) {
        return [];
      }
    }
    let cues = parseLegacyTranscript(source);
    if (!cues.length) {
      cues = parseSrv3Transcript(source);
    }
    cues.sort(function (a, b) {
      return a.start - b.start || a.order - b.order;
    });
    return cues;
  }

  function parseTimestamp(value) {
    const parts = String(value == null ? "" : value).trim().split(":");
    if (parts.length < 2 || parts.length > 3) {
      return null;
    }
    let total = 0;
    for (const part of parts) {
      if (!/^\d+$/.test(part)) {
        return null;
      }
      total = total * 60 + Number(part);
    }
    return total;
  }

  function collectPanelSegments(node, output) {
    if (!node || typeof node !== "object") {
      return output;
    }
    if (
      node.transcriptSegmentViewModel &&
      typeof node.transcriptSegmentViewModel === "object"
    ) {
      output.push(node.transcriptSegmentViewModel);
    }
    for (const key of Object.keys(node)) {
      collectPanelSegments(node[key], output);
    }
    return output;
  }

  /*
   * Parses the watch page's modern "Átirat" panel (youtubei/v1/get_panel).
   * Segment timestamps are rounded down to whole seconds by YouTube, so the
   * caller can pass startOffset to compensate for that truncation.
   */
  function parsePanelTranscript(raw, options) {
    const settings = Object.assign({ startOffset: 0 }, options || {});
    let data = raw;
    if (typeof raw === "string") {
      try {
        data = JSON.parse(raw);
      } catch (error) {
        return [];
      }
    }
    const segments = collectPanelSegments(data, []);
    if (!segments.length) {
      return [];
    }
    const cues = [];
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (!segment) {
        continue;
      }
      const start = parseTimestamp(segment.timestamp);
      if (start == null) {
        continue;
      }
      const text = cleanCaptionText(segment.simpleText);
      if (!text) {
        continue;
      }
      let nextStart = null;
      if (segments[i + 1]) {
        nextStart = parseTimestamp(segments[i + 1].timestamp);
      }
      const duration =
        nextStart != null && nextStart > start ? nextStart - start : 0.01;
      cues.push({
        start: start + settings.startOffset,
        duration: duration,
        text: text,
        order: cues.length,
      });
    }
    return cues;
  }

  function levenshtein(a, b, maxDistance) {
    const left = String(a);
    const right = String(b);
    if (left === right) {
      return 0;
    }
    if (Math.abs(left.length - right.length) > maxDistance) {
      return maxDistance + 1;
    }
    let previous = new Array(right.length + 1);
    let current = new Array(right.length + 1);
    for (let j = 0; j <= right.length; j++) {
      previous[j] = j;
    }
    for (let i = 1; i <= left.length; i++) {
      current[0] = i;
      let rowMinimum = current[0];
      for (let j = 1; j <= right.length; j++) {
        const substitution = left[i - 1] === right[j - 1] ? 0 : 1;
        current[j] = Math.min(
          previous[j] + 1,
          current[j - 1] + 1,
          previous[j - 1] + substitution
        );
        if (current[j] < rowMinimum) {
          rowMinimum = current[j];
        }
      }
      if (rowMinimum > maxDistance) {
        return maxDistance + 1;
      }
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous[right.length];
  }

  function isBalnaToken(token) {
    if (BALNA_EXACT.has(token)) {
      return true;
    }
    if (token.length < 4) {
      return false;
    }
    return levenshtein(token, BALNA_FUZZY_TARGET, 1) <= 1;
  }

  function isSulytalanToken(token) {
    if (SULYTALAN_EXACT.has(token)) {
      return true;
    }
    if (token.length < 7) {
      return false;
    }
    return (
      levenshtein(token, SULYTALAN_FUZZY_TARGET, 2) <= 2
    );
  }

  function isTailToken(token) {
    if (TAIL_WORDS.has(token)) {
      return true;
    }
    return (
      token.indexOf("fasz") === 0 ||
      token.indexOf("bassz") === 0 ||
      token.indexOf("geci") === 0
    );
  }

  function buildTokenTimeline(cues, maxTime) {
    const tokens = [];
    for (let cueIndex = 0; cueIndex < cues.length; cueIndex++) {
      const cue = cues[cueIndex];
      if (!cue || cue.start > maxTime) {
        continue;
      }
      const normalized = normalizeText(cue.text);
      if (!normalized) {
        continue;
      }
      const wordRegex = /\S+/g;
      let word;
      while ((word = wordRegex.exec(normalized))) {
        tokens.push({
          word: word[0],
          cueIndex: cueIndex,
          cueStart: cue.start,
          cueDuration: cue.duration,
          charEnd: word.index + word[0].length,
        });
      }
    }
    return tokens;
  }

  function estimateTriggerTime(cue, charEnd) {
    const speechLength = Math.max(0.35, charEnd / CHARACTERS_PER_SECOND);
    const duration = Number.isFinite(cue.duration) && cue.duration > 0
      ? cue.duration
      : speechLength;
    const offset = Math.max(0.2, Math.min(speechLength, duration));
    return cue.start + offset;
  }

  function plainCueText(value) {
    // parseTimedText decodes entities once; the timedtext feed itself sometimes
    // double-encodes the ">>" speaker markers, so decode one more time here.
    return stripAnnotations(decodeEntities(String(value == null ? "" : value)));
  }

  function adMarkerScore(normalized) {
    if (!normalized) {
      return 0;
    }
    let score = 0;
    for (const pattern of AD_STRONG_PATTERNS) {
      if (pattern.test(normalized)) {
        score += 2;
      }
    }
    for (const pattern of AD_GENERIC_PATTERNS) {
      if (pattern.test(normalized)) {
        score += 1;
      }
    }
    return score;
  }

  function estimateOffsetWithinCue(cue, rawPrefix) {
    const speechLength = Math.max(
      0.2,
      normalizeText(rawPrefix).length / CHARACTERS_PER_SECOND
    );
    const duration =
      Number.isFinite(cue.duration) && cue.duration > 0
        ? cue.duration
        : speechLength;
    return Math.max(0.2, Math.min(speechLength, duration));
  }

  /*
   * Builds sentence-level objects from the cues after the trigger. Sentences
   * can span multiple cues, and one cue can contain several sentences (the
   * ASR sometimes merges the end of the ad with the first content sentence).
   */
  function buildSentenceTimeline(cues, startIndex, maxStartTime) {
    const sentences = [];
    let current = null;
    for (let cueIndex = startIndex; cueIndex < cues.length; cueIndex++) {
      const cue = cues[cueIndex];
      if (!cue) {
        continue;
      }
      if (Number.isFinite(maxStartTime) && cue.start > maxStartTime) {
        break;
      }
      if (!Number.isFinite(cue.start)) {
        continue;
      }
      const text = plainCueText(cue.text);
      if (!text) {
        continue;
      }
      const pieces = [];
      const boundaryRegex = /[.!?…]+(?=\s|$)/g;
      let cursor = 0;
      let match;
      while ((match = boundaryRegex.exec(text))) {
        const end = match.index + match[0].length;
        pieces.push({ start: cursor, end: end, ends: true });
        cursor = end;
      }
      if (cursor < text.length) {
        pieces.push({ start: cursor, end: text.length, ends: false });
      }
      for (const piece of pieces) {
        const normalized = normalizeText(text.slice(piece.start, piece.end));
        if (!normalized) {
          continue;
        }
        if (!current) {
          const startOffset =
            piece.start === 0
              ? 0
              : estimateOffsetWithinCue(cue, text.slice(0, piece.start));
          current = {
            normalized: normalized,
            startTime: cue.start + startOffset,
            cueIndex: cueIndex,
          };
        } else {
          current.normalized = (current.normalized + " " + normalized).trim();
        }
        if (piece.ends) {
          const endsAtCueEnd = !text.slice(piece.end).trim();
          const nextCue = cues[cueIndex + 1];
          if (
            endsAtCueEnd &&
            nextCue &&
            Number.isFinite(nextCue.start) &&
            nextCue.start > cue.start
          ) {
            current.endTime = nextCue.start;
            current.endKind = "boundary";
            current.boundaryTime = nextCue.start;
          } else {
            current.endTime =
              cue.start + estimateOffsetWithinCue(cue, text.slice(0, piece.end));
            current.endKind = "estimated";
            current.boundaryTime = null;
          }
          current.endCueIndex = cueIndex;
          sentences.push(current);
          current = null;
        }
      }
    }
    return sentences;
  }

  /*
   * Finds where the sponsor spot after the trigger ends, based on the ad-like
   * sentences near the usual position. Returns null when nothing similar is
   * found, in which case the caller keeps the fixed-length fallback skip.
   */
  function findAdSkipTarget(cues, trigger, options) {
    const settings = Object.assign(
      {
        lookahead: AD_LOOKAHEAD_SECONDS,
        bridgeGap: AD_BRIDGE_GAP_SECONDS,
        endPad: AD_END_PAD_SECONDS,
        boundaryLead: AD_BOUNDARY_LEAD_SECONDS,
      },
      options || {}
    );
    if (!Array.isArray(cues) || !cues.length || !trigger) {
      return null;
    }

    let startIndex = -1;
    if (Number.isInteger(trigger.finalCueIndex) && trigger.finalCueIndex >= 0) {
      startIndex = trigger.finalCueIndex + 1;
    } else if (Number.isFinite(trigger.finalCueStart)) {
      for (let i = 0; i < cues.length; i++) {
        if (cues[i] && Math.abs(cues[i].start - trigger.finalCueStart) < 0.001) {
          startIndex = i + 1;
          break;
        }
      }
    }
    if (startIndex < 0 || startIndex >= cues.length) {
      return null;
    }

    const anchorTime = Number.isFinite(trigger.finalCueStart)
      ? trigger.finalCueStart
      : trigger.triggerTime;
    if (!Number.isFinite(anchorTime)) {
      return null;
    }
    const sentences = buildSentenceTimeline(
      cues,
      startIndex,
      anchorTime + settings.lookahead
    );

    let firstAd = -1;
    let lastAd = -1;
    for (let i = 0; i < sentences.length; i++) {
      const sentence = sentences[i];
      if (adMarkerScore(sentence.normalized) < 2) {
        continue;
      }
      if (firstAd < 0) {
        firstAd = i;
        lastAd = i;
        continue;
      }
      if (sentence.startTime - sentences[lastAd].endTime <= settings.bridgeGap) {
        lastAd = i;
      } else {
        break;
      }
    }
    if (firstAd < 0) {
      return null;
    }

    const last = sentences[lastAd];
    let targetTime;
    if (last.endKind === "boundary" && Number.isFinite(last.boundaryTime)) {
      targetTime = last.boundaryTime - settings.boundaryLead;
    } else {
      targetTime = last.endTime + settings.endPad;
    }
    if (!Number.isFinite(targetTime) || targetTime <= trigger.triggerTime + 0.5) {
      return null;
    }
    return {
      targetTime: Math.round(targetTime * 1000) / 1000,
      startTime: Math.round(sentences[firstAd].startTime * 1000) / 1000,
      matchedText: last.normalized,
      sentenceCount: lastAd - firstAd + 1,
    };
  }

  function finalizeTrigger(trigger, cues) {
    const adTarget = findAdSkipTarget(cues, trigger);
    trigger.adMarkerTime = adTarget ? adTarget.startTime : null;
    trigger.skipTargetTime = adTarget ? adTarget.targetTime : null;
    return trigger;
  }

  function findRelaxedTrigger(tokens, cues, settings) {
    // The ASR frequently mishears "Bálna" ("Bálint", "Bálint,", "Barna",
    // "Balázs", "Báró", "Bár", "Már"), so the reliable part is the direct
    // address "te súlytalan ..." right before the ad.
    for (let j = 2; j < tokens.length; j++) {
      const middle = tokens[j];
      if (!isSulytalanToken(middle.word)) {
        continue;
      }
      if (tokens[j - 1].word !== "te") {
        continue;
      }
      const first = tokens[j - 2];
      if (middle.cueStart - first.cueStart > settings.maxPhraseSeconds) {
        continue;
      }
      const lastTailIndex = Math.min(
        tokens.length - 1,
        j + settings.maxTokenGap
      );
      for (let k = j + 1; k <= lastTailIndex; k++) {
        const tail = tokens[k];
        if (!isTailToken(tail.word)) {
          continue;
        }
        if (tail.cueStart - first.cueStart > settings.maxPhraseSeconds) {
          break;
        }
        const finalCue = cues[tail.cueIndex];
        if (!finalCue || finalCue.start > settings.maxTime) {
          continue;
        }
        const triggerTime = estimateTriggerTime(finalCue, tail.charEnd);
        return {
          matchedText: tokens
            .slice(j - 2, k + 1)
            .map(function (token) {
              return token.word;
            })
            .join(" "),
          triggerTime: Math.round(triggerTime * 1000) / 1000,
          finalCueStart: finalCue.start,
          finalCueEnd: finalCue.start + finalCue.duration,
          finalCueIndex: tail.cueIndex,
          firstCueStart: first.cueStart,
          firstCharStart: first.charEnd - first.word.length,
          lastWord: tail.word,
          confidence: 0.8,
        };
      }
      // Some ASR tracks drop the closing word ("Már te súlytalan"). Accept
      // that only when the phrase ends the cue, so a random "te súlytalan"
      // mid-sentence does not arm the skip.
      const nextToken = tokens[j + 1];
      const endsCue = !nextToken || nextToken.cueIndex !== middle.cueIndex;
      const finalCue = cues[middle.cueIndex];
      if (endsCue && finalCue && finalCue.start <= settings.maxTime) {
        const triggerTime = estimateTriggerTime(finalCue, middle.charEnd);
        return {
          matchedText: tokens
            .slice(j - 2, j + 1)
            .map(function (token) {
              return token.word;
            })
            .join(" "),
          triggerTime: Math.round(triggerTime * 1000) / 1000,
          finalCueStart: finalCue.start,
          finalCueEnd: finalCue.start + finalCue.duration,
          finalCueIndex: middle.cueIndex,
          firstCueStart: first.cueStart,
          firstCharStart: first.charEnd - first.word.length,
          lastWord: middle.word,
          confidence: 0.7,
        };
      }
    }
    return null;
  }

  function findTrigger(cues, options) {
    const settings = Object.assign(
      {
        maxTime: SEARCH_WINDOW_SECONDS,
        maxTokenGap: 7,
        maxPhraseSeconds: 12,
      },
      options || {}
    );
    if (!Array.isArray(cues) || !cues.length) {
      return null;
    }
    const tokens = buildTokenTimeline(cues, settings.maxTime);
    if (!tokens.length) {
      return null;
    }

    for (let i = 0; i < tokens.length; i++) {
      const first = tokens[i];
      if (!isBalnaToken(first.word)) {
        continue;
      }
      const lastBalnaIndex = Math.min(
        tokens.length - 1,
        i + settings.maxTokenGap
      );
      for (let j = i + 1; j <= lastBalnaIndex; j++) {
        const middle = tokens[j];
        if (!isSulytalanToken(middle.word)) {
          continue;
        }
        if (middle.cueStart - first.cueStart > settings.maxPhraseSeconds) {
          break;
        }
        const lastTailIndex = Math.min(
          tokens.length - 1,
          j + settings.maxTokenGap
        );
        for (let k = j + 1; k <= lastTailIndex; k++) {
          const tail = tokens[k];
          if (!isTailToken(tail.word)) {
            continue;
          }
          if (tail.cueStart - first.cueStart > settings.maxPhraseSeconds) {
            break;
          }
          const finalCue = cues[tail.cueIndex];
          if (!finalCue || finalCue.start > settings.maxTime) {
            continue;
          }
          const triggerTime = estimateTriggerTime(finalCue, tail.charEnd);
          const exactBalna = first.word === "balna" || first.word === "balla";
          const exactSulytalan = SULYTALAN_EXACT.has(middle.word);
          const isVagy = tail.word === "vagy";
          const confidence =
            0.8 + (exactBalna ? 0.1 : 0) + (exactSulytalan ? 0.05 : 0) +
            (isVagy ? 0.05 : 0);
          return finalizeTrigger(
            {
              matchedText: tokens
                .slice(i, k + 1)
                .map(function (token) {
                  return token.word;
                })
                .join(" "),
              triggerTime: Math.round(triggerTime * 1000) / 1000,
              finalCueStart: finalCue.start,
              finalCueEnd: finalCue.start + finalCue.duration,
              finalCueIndex: tail.cueIndex,
              firstCueStart: first.cueStart,
              firstCharStart: first.charEnd - first.word.length,
              lastWord: tail.word,
              confidence: Math.round(confidence * 1000) / 1000,
            },
            cues
          );
        }
      }
    }
    const relaxed = findRelaxedTrigger(tokens, cues, settings);
    return relaxed ? finalizeTrigger(relaxed, cues) : null;
  }

  return {
    TARGET_CHANNEL_ID: TARGET_CHANNEL_ID,
    TARGET_CHANNEL_HANDLE: TARGET_CHANNEL_HANDLE,
    SEARCH_WINDOW_SECONDS: SEARCH_WINDOW_SECONDS,
    DEFAULT_SKIP_SECONDS: DEFAULT_SKIP_SECONDS,
    stripAnnotations: stripAnnotations,
    normalizeText: normalizeText,
    decodeEntities: decodeEntities,
    parseTimedText: parseTimedText,
    parsePanelTranscript: parsePanelTranscript,
    parseTimestamp: parseTimestamp,
    findTrigger: findTrigger,
    findAdSkipTarget: findAdSkipTarget,
    levenshtein: function (a, b) {
      return levenshtein(a, b, Math.max(String(a).length, String(b).length));
    },
  };
});
