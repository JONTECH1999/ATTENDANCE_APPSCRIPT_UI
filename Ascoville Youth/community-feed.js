(() => {
  const feed = document.querySelector("#community-feed");
  const status = document.querySelector("#community-feed-status");
  const loadMoreButton = document.querySelector("#community-feed-load-more");
  const feedEnd = document.querySelector(".feed-end");
  const diaryFeedStatus = document.querySelector("#diary-feed-status");
  const diaryStoryList = document.querySelector(".stories-list");
  const diaryViewer = document.querySelector("#diary-story-viewer");
  const diaryViewerTitle = document.querySelector("#diary-viewer-title");
  const diaryViewerProfileImage = document.querySelector("#diary-viewer-profile-image");
  const diaryViewerProfileFallback = document.querySelector("#diary-viewer-profile-fallback");
  const diaryViewerCount = document.querySelector("#diary-viewer-count");
  const diaryViewerProgress = document.querySelector("#diary-viewer-progress");
  const diaryViewerMedia = document.querySelector("#diary-viewer-media");
  const diaryViewerStatus = document.querySelector("#diary-viewer-status");
  const diaryViewerCaption = document.querySelector("#diary-viewer-caption");
  const diaryViewerMusic = document.querySelector("#diary-viewer-music");
  const diaryImageDurationMs = 5000;
  const diaryImageLoadingDelayMs = 500;
  const communityFeedPageSize = 20;
  const minimumCommunityCarouselAspectRatio = 3 / 4;
  const communityCarouselTransitionMs = 320;
  const renderedCommunityPosts = new Map();
  let nextCommunityPostCursor = null;
  let communityFeedReady = false;
  let communityFeedLoadingMore = false;
  const communityCarouselPreloaders = new WeakMap();
  const communityPostImageObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const media = entry.target;
        const image = media.querySelector(".community-post-image");
        const bounds = media.getBoundingClientRect();
        const fetchPriority = bounds.bottom > 0 && bounds.top < window.innerHeight ? "high" : "low";
        if (image?.dataset.deferredSrc) {
          image.fetchPriority = fetchPriority;
          image.src = image.dataset.deferredSrc;
          delete image.dataset.deferredSrc;
        }
        communityCarouselPreloaders.get(media)?.(fetchPriority);
        observer.unobserve(media);
      });
    }, { rootMargin: "900px 0px" })
    : null;
  const communityPostVisibilityObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const media = entry.target;
        const image = media.querySelector(".community-post-image");
        if (image && !image.dataset.deferredSrc) image.fetchPriority = "high";
        communityCarouselPreloaders.get(media)?.("high");
        observer.unobserve(entry.target);
      });
    })
    : null;
  let sharedProfileImageUrl = "";
  let diaryTopics = [];
  let currentDiaryTopic = null;
  let currentDiaryTopicIndex = -1;
  let currentDiaryIndex = 0;
  let diarySwipeStart = null;
  let diaryPointerSwipeStart = null;
  let diarySuppressTapUntil = 0;
  let diaryIgnoreTouchUntil = 0;
  let diaryCardTransitionTimer = 0;
  let diaryAdvanceTimer = 0;
  const diaryImagePreloads = new Map();
  let diaryAudio = null;
  let diaryImageLoadingTimer = 0;
  let diaryMusicMuted = false;

  function setImageFrameBackdrop(container, image, backgroundColor = null) {
    if (!image.naturalWidth) return;
    if (backgroundColor) {
      container.style.setProperty("--image-frame-backdrop", backgroundColor);
      return;
    }
    const frameAspectRatio = Number(container.dataset.frameAspectRatio);
    if (Number.isFinite(frameAspectRatio) && frameAspectRatio > 0) {
      const imageAspectRatio = image.naturalWidth / image.naturalHeight;
      if (Math.abs(imageAspectRatio - frameAspectRatio) / frameAspectRatio <= 0.01) {
        container.style.removeProperty("--image-frame-backdrop");
        return;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = 12;
    canvas.height = 12;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;

    try {
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let totalBrightness = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        totalBrightness += pixels[index] * 0.2126
          + pixels[index + 1] * 0.7152
          + pixels[index + 2] * 0.0722;
      }
      const averageBrightness = totalBrightness / (pixels.length / 4);
      container.style.setProperty(
        "--image-frame-backdrop",
        averageBrightness >= 128 ? "#f7f7f7" : "#090a0d"
      );
    } catch (error) {
      container.style.setProperty("--image-frame-backdrop", "#090a0d");
      console.warn("Could not sample a photo to match its background:", error);
    }
  }

  function readImageDimensions(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const isPng = bytes.length >= 24
      && bytes[0] === 0x89 && bytes[1] === 0x50
      && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (isPng) {
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }

    const isWebp = bytes.length >= 30
      && bytes[0] === 0x52 && bytes[1] === 0x49
      && bytes[2] === 0x46 && bytes[3] === 0x46
      && bytes[8] === 0x57 && bytes[9] === 0x45
      && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (isWebp) {
      const chunk = String.fromCharCode(...bytes.slice(12, 16));
      if (chunk === "VP8X") {
        return {
          width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
          height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
        };
      }
      if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
        return {
          width: 1 + ((bytes[22] & 0x3f) << 8) + bytes[21],
          height: 1 + ((bytes[24] & 0x0f) << 10) + (bytes[23] << 2) + ((bytes[22] & 0xc0) >> 6)
        };
      }
      if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
        return {
          width: (bytes[26] + (bytes[27] << 8)) & 0x3fff,
          height: (bytes[28] + (bytes[29] << 8)) & 0x3fff
        };
      }
    }

    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    let orientation = 1;
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) break;
      const marker = bytes[offset];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || marker === 0xd8 || marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) {
        offset += 1;
        continue;
      }
      if (offset + 2 >= bytes.length) break;
      const segmentLength = view.getUint16(offset + 1);
      if (segmentLength < 2 || offset + segmentLength + 1 > bytes.length) break;
      const segmentStart = offset + 3;

      if (marker === 0xe1 && segmentLength >= 16
        && bytes[segmentStart] === 0x45 && bytes[segmentStart + 1] === 0x78
        && bytes[segmentStart + 2] === 0x69 && bytes[segmentStart + 3] === 0x66
        && bytes[segmentStart + 4] === 0 && bytes[segmentStart + 5] === 0) {
        const tiffStart = segmentStart + 6;
        const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
        if (littleEndian || bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d) {
          const ifdStart = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
          if (ifdStart + 2 <= bytes.length) {
            const entryCount = view.getUint16(ifdStart, littleEndian);
            for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
              const entry = ifdStart + 2 + entryIndex * 12;
              if (entry + 12 > bytes.length) break;
              if (view.getUint16(entry, littleEndian) === 0x0112
                && view.getUint16(entry + 2, littleEndian) === 3
                && view.getUint32(entry + 4, littleEndian) >= 1) {
                orientation = view.getUint16(entry + 8, littleEndian);
                break;
              }
            }
          }
        }
      }

      if (startOfFrameMarkers.has(marker) && segmentLength >= 7) {
        let width = view.getUint16(offset + 6);
        let height = view.getUint16(offset + 4);
        if (orientation >= 5 && orientation <= 8) [width, height] = [height, width];
        return width > 0 && height > 0 ? { width, height } : null;
      }
      offset += segmentLength + 1;
    }
    return null;
  }

  function initials(value) {
    return String(value || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "A";
  }

  function prepareCommunityPostImage(media, image, url, prioritizeImage, preloadNextPhoto) {
    media.classList.add("is-image-pending");
    image.decoding = "async";
    image.crossOrigin = "anonymous";
    image.addEventListener("load", () => {
      media.classList.remove("is-image-pending");
      if (media.classList.contains("community-post-carousel")) {
        const aspectRatio = Math.max(
          Number(media.dataset.frameAspectRatio) || image.naturalWidth / image.naturalHeight,
          minimumCommunityCarouselAspectRatio
        );
        media.dataset.frameAspectRatio = String(aspectRatio);
        media.style.setProperty("--community-post-aspect-ratio", String(aspectRatio));
      }
      setImageFrameBackdrop(media, image, "var(--beige)");
    }, { once: true });

    if (prioritizeImage || !communityPostImageObserver) {
      image.loading = prioritizeImage ? "eager" : "lazy";
      image.fetchPriority = prioritizeImage ? "high" : "low";
      image.src = url;
    } else {
      image.loading = "eager";
      image.fetchPriority = "low";
      image.dataset.deferredSrc = url;
    }

    if (communityPostImageObserver) {
      if (preloadNextPhoto) communityCarouselPreloaders.set(media, preloadNextPhoto);
      communityPostImageObserver.observe(media);
    } else if (preloadNextPhoto) preloadNextPhoto();
    if (communityPostVisibilityObserver) communityPostVisibilityObserver.observe(media);
  }

  function setStatus(message, isError) {
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle("error", Boolean(isError));
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.valueOf())) return "";
    return new Intl.DateTimeFormat("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric"
    }).format(date);
  }

  function addImageErrorHandler(image, parent, message) {
    image.addEventListener("error", () => {
      communityPostImageObserver?.unobserve(parent);
      communityPostVisibilityObserver?.unobserve(parent);
      parent.remove();
      setStatus(message, true);
    }, { once: true });
  }

  function setDiaryFeedStatus(message, isError = false) {
    diaryFeedStatus.textContent = message;
    diaryFeedStatus.hidden = !message;
    diaryFeedStatus.classList.toggle("error", isError);
    diaryViewerStatus.textContent = message;
    diaryViewerStatus.hidden = !message;
    diaryViewerStatus.classList.toggle("error", isError);
  }

  function renderDiaryProfileImage(url) {
    sharedProfileImageUrl = url || "";
    diaryViewerProfileImage.hidden = !url;
    diaryViewerProfileFallback.hidden = Boolean(url);
    if (!url) {
      diaryViewerProfileImage.removeAttribute("src");
      renderCommunityPostAvatars();
      return;
    }
    diaryViewerProfileImage.addEventListener("error", () => {
      if (diaryViewerProfileImage.src !== url) return;
      diaryViewerProfileImage.hidden = true;
      diaryViewerProfileFallback.hidden = false;
      setDiaryFeedStatus("The Youth Diary profile photo could not be displayed.", true);
    }, { once: true });
    diaryViewerProfileImage.src = url;
    renderCommunityPostAvatars();
  }

  function setCommunityPostAvatar(avatar, name) {
    avatar.replaceChildren();
    if (!sharedProfileImageUrl) {
      avatar.textContent = initials(name);
      return;
    }
    const image = document.createElement("img");
    image.src = sharedProfileImageUrl;
    image.alt = "";
    image.addEventListener("error", () => {
      if (avatar.firstChild !== image) return;
      avatar.textContent = initials(name);
    }, { once: true });
    avatar.appendChild(image);
  }

  function renderCommunityPostAvatars() {
    feed.querySelectorAll(".community-post-avatar").forEach(avatar => {
      setCommunityPostAvatar(avatar, avatar.dataset.author || "Ascoville Youth");
    });
  }

  function updateDiaryMusicButton() {
    const isPaused = !diaryAudio || diaryAudio.paused;
    const isMuted = diaryMusicMuted;
    const label = isPaused
      ? "Play topic background music"
      : isMuted
        ? "Unmute topic background music"
        : "Mute topic background music";
    diaryViewerMusic.setAttribute("aria-label", label);
    diaryViewerMusic.setAttribute("aria-pressed", String(!isMuted));
    diaryViewerMusic.title = label;
    diaryViewerMusic.querySelector("use").setAttribute("href", isMuted ? "#icon-muted" : "#icon-volume");
  }

  function pauseDiaryMusic() {
    if (diaryAudio && !diaryAudio.paused) diaryAudio.pause();
    updateDiaryMusicButton();
  }

  function closeDiaryViewer() {
    window.clearTimeout(diaryAdvanceTimer);
    diaryAdvanceTimer = 0;
    window.clearTimeout(diaryImageLoadingTimer);
    diaryImageLoadingTimer = 0;
    settleDiaryCardTransition();
    clearDiaryImagePreloads();
    pauseDiaryMusic();
    diaryViewerMedia.querySelectorAll("video").forEach(video => video.pause());
    diaryViewerMedia.classList.remove("is-loading");
    diaryViewerMedia.setAttribute("aria-busy", "false");
    if (diaryViewer.open) diaryViewer.close();
    diaryViewer.classList.remove("is-video");
    diaryViewer.classList.remove("is-text-only");
    currentDiaryTopic = null;
    currentDiaryTopicIndex = -1;
  }

  function advanceDiaryItem(topic, index) {
    if (currentDiaryTopic !== topic || currentDiaryIndex !== index) return;
    if (!navigateDiaryStory(1)) closeDiaryViewer();
  }

  function clearDiaryImagePreloads() {
    diaryImagePreloads.forEach(image => image.removeAttribute("src"));
    diaryImagePreloads.clear();
  }

  function preloadNextDiaryImage(topic, index) {
    for (const [preloadedIndex, image] of diaryImagePreloads) {
      if (preloadedIndex !== index + 1) {
        image.removeAttribute("src");
        diaryImagePreloads.delete(preloadedIndex);
      }
    }

    const nextIndex = index + 1;
    const nextItem = topic.items[nextIndex];
    if (!nextItem || nextItem.mediaType !== "image" || diaryImagePreloads.has(nextIndex)) return;
    const image = new Image();
    image.decoding = "async";
    image.crossOrigin = "anonymous";
    image.fetchPriority = "low";
    diaryImagePreloads.set(nextIndex, image);
    image.addEventListener("error", () => {
      if (diaryImagePreloads.get(nextIndex) === image) diaryImagePreloads.delete(nextIndex);
    }, { once: true });
    image.src = nextItem.mediaUrl;
  }

  function startDiaryImageTimer(topic, index) {
    if (currentDiaryTopic !== topic || currentDiaryIndex !== index) return;
    diaryViewerProgress.classList.add("is-running");
    diaryAdvanceTimer = window.setTimeout(
      () => advanceDiaryItem(topic, index),
      diaryImageDurationMs
    );
  }

  function settleDiaryCardTransition() {
    window.clearTimeout(diaryCardTransitionTimer);
    diaryCardTransitionTimer = 0;
    const cards = [...diaryViewerMedia.querySelectorAll(".diary-story-card")];
    const currentCard = cards.find(card =>
      !card.classList.contains("is-card-leaving-topic-next") &&
      !card.classList.contains("is-card-leaving-topic-previous") &&
      !card.classList.contains("is-card-leaving-photo")
    ) || cards[cards.length - 1];
    cards.forEach(card => {
      if (card !== currentCard) card.remove();
    });
    if (currentCard) {
      currentCard.classList.remove(
        "is-card-entering-topic-next",
        "is-card-entering-topic-previous",
        "is-card-leaving-topic-next",
        "is-card-leaving-topic-previous",
        "is-card-entering-photo",
        "is-card-leaving-photo"
      );
      currentCard.removeAttribute("aria-hidden");
    }
  }

  function transitionDiaryCard(previousCard, nextCard, direction, transitionType) {
    const directionName = direction > 0 ? "next" : "previous";
    const transitionName = transitionType === "topic" ? "topic" : "photo";
    if (transitionName === "topic") {
      const shift = diaryViewerMedia.clientWidth;
      nextCard.style.setProperty("--diary-topic-shift", `${direction > 0 ? shift : -shift}px`);
      previousCard.style.setProperty("--diary-topic-shift", `${direction > 0 ? -shift : shift}px`);
    }
    previousCard.classList.add(
      transitionName === "topic" ? `is-card-leaving-topic-${directionName}` : "is-card-leaving-photo"
    );
    previousCard.setAttribute("aria-hidden", "true");
    nextCard.classList.add(
      transitionName === "topic" ? `is-card-entering-topic-${directionName}` : "is-card-entering-photo"
    );
    const finishTransition = () => {
      if (nextCard.parentElement !== diaryViewerMedia) return;
      window.clearTimeout(diaryCardTransitionTimer);
      previousCard.remove();
      nextCard.classList.remove(
        "is-card-entering-topic-next",
        "is-card-entering-topic-previous",
        "is-card-entering-photo"
      );
      nextCard.style.removeProperty("--diary-topic-shift");
      diaryCardTransitionTimer = 0;
    };
    nextCard.addEventListener("animationend", finishTransition, { once: true });
    diaryCardTransitionTimer = window.setTimeout(finishTransition, 500);
  }

  function animateDiaryCardEntry(card, direction, transitionType) {
    if (transitionType === "topic") {
      const shift = diaryViewerMedia.clientWidth;
      card.style.setProperty("--diary-topic-shift", `${direction > 0 ? shift : -shift}px`);
    }
    const className = transitionType === "topic"
      ? `is-card-entering-topic-${direction > 0 ? "next" : "previous"}`
      : "is-card-entering-photo";
    card.classList.add(className);
    card.addEventListener("animationend", () => {
      card.classList.remove(className);
      card.style.removeProperty("--diary-topic-shift");
    }, { once: true });
  }

  function showDiaryItem(index, direction = 0, transitionType = "photo") {
    if (!currentDiaryTopic || !currentDiaryTopic.items.length) return;
    window.clearTimeout(diaryAdvanceTimer);
    diaryAdvanceTimer = 0;
    window.clearTimeout(diaryImageLoadingTimer);
    diaryImageLoadingTimer = 0;
    diaryViewerMedia.classList.remove("is-loading");
    diaryViewerMedia.setAttribute("aria-busy", "false");
    diaryViewerProgress.classList.remove("is-running");
    if (index < 0 || index >= currentDiaryTopic.items.length) return;
    settleDiaryCardTransition();
    currentDiaryIndex = index;
    const item = currentDiaryTopic.items[currentDiaryIndex];
    const isVideo = item.mediaType === "video";
    diaryViewer.classList.toggle("is-video", isVideo);
    diaryViewerTitle.textContent = `${currentDiaryTopic.title} · Ascoville`;
    diaryViewerCount.textContent = `${currentDiaryIndex + 1} / ${currentDiaryTopic.items.length}`;
    diaryViewerCaption.textContent = item.caption || "";
    diaryViewerProgress.replaceChildren();
    currentDiaryTopic.items.forEach((_, itemIndex) => {
      const progress = document.createElement("span");
      if (itemIndex < currentDiaryIndex) progress.classList.add("completed");
      else if (itemIndex === currentDiaryIndex) progress.classList.add("current");
      diaryViewerProgress.appendChild(progress);
    });

    if (isVideo) {
      pauseDiaryMusic();
      diaryViewerMedia.classList.remove("is-loading");
      diaryViewerMedia.setAttribute("aria-busy", "false");
      diaryViewerMedia.style.removeProperty("--image-frame-backdrop");
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "none";
      video.src = item.mediaUrl;
      video.setAttribute("aria-label", item.caption || `${currentDiaryTopic.title} video`);
      video.addEventListener("play", pauseDiaryMusic);
      const videoTopic = currentDiaryTopic;
      const videoIndex = currentDiaryIndex;
      video.addEventListener("ended", () => advanceDiaryItem(videoTopic, videoIndex), { once: true });
      video.addEventListener("error", () => setDiaryFeedStatus("A Diary video could not be loaded.", true), { once: true });
      const previousCard = diaryViewerMedia.querySelector(".diary-story-card");
      const nextCard = document.createElement("div");
      nextCard.className = "diary-story-card diary-story-video-card";
      nextCard.appendChild(video);
      if (direction && previousCard) {
        diaryViewerMedia.replaceChildren(previousCard, nextCard);
        transitionDiaryCard(previousCard, nextCard, direction, transitionType);
      } else {
        diaryViewerMedia.replaceChildren(nextCard);
        if (direction) animateDiaryCardEntry(nextCard, direction, transitionType);
      }
      preloadNextDiaryImage(currentDiaryTopic, currentDiaryIndex);
      diaryViewerMusic.hidden = true;
    } else {
      const imageTopic = currentDiaryTopic;
      const imageIndex = currentDiaryIndex;
      const image = diaryImagePreloads.get(imageIndex) || new Image();
      diaryImagePreloads.delete(imageIndex);
      image.alt = item.caption || currentDiaryTopic.title;
      image.decoding = "async";
      image.fetchPriority = "high";
      image.crossOrigin = "anonymous";
      image.draggable = false;
      diaryViewerMedia.style.removeProperty("--image-frame-backdrop");
      diaryViewerMedia.classList.remove("is-loading");
      diaryViewerMedia.setAttribute("aria-busy", "true");
      let imageFinished = false;
      let imageDecoding = false;
      const finishImageLoad = async () => {
        if (imageFinished || imageDecoding || currentDiaryTopic !== imageTopic || currentDiaryIndex !== imageIndex) return;
        imageDecoding = true;
        try {
          if (typeof image.decode === "function") await image.decode();
        } catch (error) {
          if (!image.naturalWidth) {
            failImageLoad();
            return;
          }
          console.warn("Could not decode a Diary photo before displaying it:", error);
        }
        if (currentDiaryTopic !== imageTopic || currentDiaryIndex !== imageIndex) return;
        window.clearTimeout(diaryImageLoadingTimer);
        diaryImageLoadingTimer = 0;
        imageFinished = true;
        imageDecoding = false;
        diaryViewerMedia.classList.remove("is-loading");
        diaryViewerMedia.setAttribute("aria-busy", "false");
        setImageFrameBackdrop(diaryViewerMedia, image);
        const previousCard = diaryViewerMedia.querySelector(".diary-story-card");
        const nextCard = document.createElement("div");
        nextCard.className = "diary-story-card";
        nextCard.appendChild(image);
        if (direction && previousCard) {
          diaryViewerMedia.replaceChildren(previousCard, nextCard);
          transitionDiaryCard(previousCard, nextCard, direction, transitionType);
        } else {
          diaryViewerMedia.replaceChildren(nextCard);
          if (direction) animateDiaryCardEntry(nextCard, direction, transitionType);
        }
        preloadNextDiaryImage(imageTopic, imageIndex);
        window.requestAnimationFrame(() => {
          if (diaryViewerMedia.contains(image)) startDiaryImageTimer(imageTopic, imageIndex);
        });
      };
      const failImageLoad = () => {
        if (imageFinished || currentDiaryTopic !== imageTopic || currentDiaryIndex !== imageIndex) return;
        window.clearTimeout(diaryImageLoadingTimer);
        diaryImageLoadingTimer = 0;
        imageFinished = true;
        imageDecoding = false;
        diaryViewerMedia.classList.remove("is-loading");
        diaryViewerMedia.setAttribute("aria-busy", "false");
        diaryViewerMedia.replaceChildren();
        setDiaryFeedStatus("A Diary photo could not be loaded.", true);
        preloadNextDiaryImage(imageTopic, imageIndex);
        startDiaryImageTimer(imageTopic, imageIndex);
      };
      const loadingTimer = window.setTimeout(() => {
        if (diaryImageLoadingTimer === loadingTimer) diaryImageLoadingTimer = 0;
        if (!imageFinished && currentDiaryTopic === imageTopic && currentDiaryIndex === imageIndex) {
          diaryViewerMedia.classList.add("is-loading");
        }
      }, diaryImageLoadingDelayMs);
      diaryImageLoadingTimer = loadingTimer;
      image.addEventListener("load", finishImageLoad, { once: true });
      image.addEventListener("error", failImageLoad, { once: true });
      if (image.src !== item.mediaUrl) image.src = item.mediaUrl;
      if (image.complete) {
        if (image.naturalWidth) finishImageLoad();
        else failImageLoad();
      }
      diaryViewerMusic.hidden = !currentDiaryTopic.musicUrl;
      if (currentDiaryTopic.musicUrl) {
        if (!diaryAudio || diaryAudio.dataset.topicId !== currentDiaryTopic.id) {
          pauseDiaryMusic();
          if (diaryAudio instanceof HTMLVideoElement) diaryAudio.remove();
          const musicIsVideo = currentDiaryTopic.musicIsVideo === true ||
            /\.(mp4|webm|mov)(?:[?#].*)?$/i.test(currentDiaryTopic.musicUrl);
          const musicPlayer = document.createElement(musicIsVideo ? "video" : "audio");
          musicPlayer.src = currentDiaryTopic.musicUrl;
          musicPlayer.preload = "auto";
          musicPlayer.dataset.topicId = currentDiaryTopic.id;
          if (musicIsVideo) {
            musicPlayer.className = "community-post-audio";
            musicPlayer.playsInline = true;
            musicPlayer.setAttribute("aria-hidden", "true");
            musicPlayer.tabIndex = -1;
            diaryViewer.appendChild(musicPlayer);
          }
          diaryAudio = musicPlayer;
          const start = Number(currentDiaryTopic.audioStartSeconds);
          const end = Number(currentDiaryTopic.audioEndSeconds);
          diaryAudio.dataset.segmentStart = Number.isFinite(start) && start >= 0 ? String(start) : "0";
          diaryAudio.dataset.segmentEnd = Number.isFinite(end) && end > start ? String(end) : "";
          diaryAudio.addEventListener("loadedmetadata", () => {
            const segmentStart = Number(musicPlayer.dataset.segmentStart);
            const segmentEnd = Number(musicPlayer.dataset.segmentEnd);
            if (segmentStart >= musicPlayer.duration || segmentEnd && segmentEnd > musicPlayer.duration + 0.25) {
              setDiaryFeedStatus("This topic’s music segment is outside the track duration.", true);
              musicPlayer.pause();
              return;
            }
            if (musicPlayer.currentTime < segmentStart || segmentEnd && musicPlayer.currentTime >= segmentEnd) {
              musicPlayer.currentTime = segmentStart;
            }
          }, { once: true });
          musicPlayer.addEventListener("timeupdate", () => {
            const segmentEnd = Number(musicPlayer.dataset.segmentEnd);
            if (segmentEnd && musicPlayer.currentTime >= segmentEnd) {
              musicPlayer.currentTime = Number(musicPlayer.dataset.segmentStart);
            }
          });
          musicPlayer.addEventListener("ended", () => {
            musicPlayer.currentTime = Number(musicPlayer.dataset.segmentStart);
            musicPlayer.play().catch(handleDiaryMusicPlayError);
          });
          musicPlayer.addEventListener("error", () => {
            pauseDiaryMusic();
            setDiaryFeedStatus("The topic soundtrack could not be loaded.", true);
          }, { once: true });
          musicPlayer.addEventListener("play", updateDiaryMusicButton);
          musicPlayer.addEventListener("pause", updateDiaryMusicButton);
          musicPlayer.addEventListener("volumechange", updateDiaryMusicButton);
        }
        diaryAudio.muted = diaryMusicMuted;
        const segmentStart = Number(diaryAudio.dataset.segmentStart);
        const segmentEnd = Number(diaryAudio.dataset.segmentEnd);
        if (diaryAudio.currentTime < segmentStart || segmentEnd && diaryAudio.currentTime >= segmentEnd) {
          diaryAudio.currentTime = segmentStart;
        }
        diaryAudio.play().catch(handleDiaryMusicPlayError);
      }
    }
    updateDiaryMusicButton();
  }

  function handleDiaryMusicPlayError(error) {
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      setDiaryFeedStatus("Tap the music icon to start the topic soundtrack.");
      updateDiaryMusicButton();
      return;
    }
    console.error("Could not play the Diary topic soundtrack:", error);
    setDiaryFeedStatus("The topic soundtrack could not be played.", true);
  }

  function openDiaryTopic(topic) {
    window.pauseCommunityMusic?.();
    pauseDiaryMusic();
    clearDiaryImagePreloads();
    currentDiaryTopic = topic;
    currentDiaryTopicIndex = diaryTopics.indexOf(topic);
    currentDiaryIndex = 0;
    const items = Array.isArray(topic.items) ? topic.items : [];
    diaryViewer.classList.add("is-text-only");
    diaryViewerMedia.replaceChildren();
    diaryViewerProgress.replaceChildren();
    diaryViewerTitle.textContent = `${topic.title} · Ascoville`;
    diaryViewerCount.textContent = items.length ? `${items.length} text entries` : "No entries";
    diaryViewerCaption.textContent = "";
    diaryViewerMusic.hidden = true;
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "diary-viewer-empty";
      empty.textContent = "This Diary topic has no entries yet.";
      diaryViewerMedia.appendChild(empty);
    } else {
      items.forEach((item, index) => {
        const entry = document.createElement("article");
        entry.className = "diary-text-entry";
        const number = document.createElement("span");
        number.className = "diary-text-entry-number";
        number.textContent = `Entry ${index + 1}`;
        const caption = document.createElement("p");
        caption.textContent = String(item.caption || "Media omitted for now.");
        entry.append(number, caption);
        diaryViewerMedia.appendChild(entry);
      });
    }
    if (!diaryViewer.open) diaryViewer.showModal();
  }

  function navigateDiaryStory(direction) {
    if (diaryViewer.classList.contains("is-text-only")) return false;
    if (!currentDiaryTopic || !direction) return false;
    const nextItemIndex = currentDiaryIndex + Math.sign(direction);
    if (nextItemIndex >= 0 && nextItemIndex < currentDiaryTopic.items.length) {
      showDiaryItem(nextItemIndex, direction, "photo");
      return true;
    }

    let nextTopicIndex = currentDiaryTopicIndex + Math.sign(direction);
    while (nextTopicIndex >= 0 && nextTopicIndex < diaryTopics.length) {
      const nextTopic = diaryTopics[nextTopicIndex];
      if (nextTopic.items.length) {
        currentDiaryTopicIndex = nextTopicIndex;
        currentDiaryTopic = nextTopic;
        clearDiaryImagePreloads();
        showDiaryItem(direction > 0 ? 0 : nextTopic.items.length - 1, direction, "topic");
        return true;
      }
      nextTopicIndex += Math.sign(direction);
    }
    return false;
  }

  function navigateDiaryTopic(direction) {
    if (diaryViewer.classList.contains("is-text-only")) return false;
    if (!currentDiaryTopic || !direction || currentDiaryTopicIndex < 0) return false;
    let nextTopicIndex = currentDiaryTopicIndex + Math.sign(direction);
    while (nextTopicIndex >= 0 && nextTopicIndex < diaryTopics.length) {
      const nextTopic = diaryTopics[nextTopicIndex];
      if (nextTopic.items.length) {
        currentDiaryTopicIndex = nextTopicIndex;
        currentDiaryTopic = nextTopic;
        clearDiaryImagePreloads();
        showDiaryItem(0, direction, "topic");
        return true;
      }
      nextTopicIndex += Math.sign(direction);
    }
    return false;
  }

  function fitStoryName(name) {
    let fontSize = 14;
    name.style.fontSize = `${fontSize}px`;
    while (name.scrollWidth > name.clientWidth && fontSize > 9) {
      fontSize = Math.max(9, fontSize - 0.5);
      name.style.fontSize = `${fontSize}px`;
    }
  }

  function fitAllStoryNames() {
    diaryStoryList.querySelectorAll(".story-name").forEach(fitStoryName);
  }

  function renderDiaryTopics() {
    diaryStoryList.replaceChildren();
    diaryTopics.forEach(topic => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "story";
      button.dataset.diaryTopicId = topic.id;
      button.setAttribute("aria-label", `Open ${topic.title} Diary, ${topic.items.length} entries`);
      const photo = document.createElement("span");
      photo.className = "story-photo";
      const placeholder = document.createElement("span");
      placeholder.className = "story-photo-empty";
      placeholder.textContent = `${topic.items.length} entries`;
      photo.appendChild(placeholder);
      const name = document.createElement("span");
      name.className = "story-name";
      name.textContent = topic.title;
      name.title = topic.title;
      button.append(photo, name);
      diaryStoryList.appendChild(button);
      fitStoryName(name);
    });
    if (!diaryTopics.length) setDiaryFeedStatus("No Youth Diary topics have been shared yet.");
    else setDiaryFeedStatus("");
  }

  document.fonts?.ready.then(fitAllStoryNames);
  window.addEventListener("resize", fitAllStoryNames, { passive: true });

  function makeCarousel(post, mediaUrls, prioritizeImage) {
    const media = document.createElement("div");
    media.className = "community-post-media community-post-carousel";
    media.setAttribute("aria-label", `Photo carousel with ${mediaUrls.length} photos`);

    const image = document.createElement("img");
    image.className = "community-post-image";
    image.alt = post.caption || "Community post photo";
    image.crossOrigin = "anonymous";
    const dots = document.createElement("div");
    dots.className = "carousel-dots";
    dots.setAttribute("aria-label", "Choose a photo");
    const previousTapZone = document.createElement("button");
    previousTapZone.type = "button";
    previousTapZone.className = "community-carousel-tap-zone previous";
    previousTapZone.setAttribute("aria-label", "Previous photo");
    previousTapZone.addEventListener("click", () => changePhoto(activeIndex - 1));
    const nextTapZone = document.createElement("button");
    nextTapZone.type = "button";
    nextTapZone.className = "community-carousel-tap-zone next";
    nextTapZone.setAttribute("aria-label", "Next photo");
    nextTapZone.addEventListener("click", () => changePhoto(activeIndex + 1));
    let activeIndex = 0;
    let carouselNearViewport = false;
    let isChangingPhoto = false;
    let pointerStart = null;
    let dragUpdateFrame = 0;
    let pendingDragPosition = null;
    let dragUnderlay = null;
    let dragTargetIndex = null;
    let carouselFrameAspectRatio = null;
    let aspectRatioScanPromise = null;
    let aspectRatioScanScheduled = false;
    const photoCache = new Map();
    const photoDecodePromises = new WeakMap();

    function getPhoto(index, fetchPriority = "low") {
      if (!photoCache.has(index)) {
        const photo = new Image();
        photo.decoding = "async";
        photo.crossOrigin = "anonymous";
        photo.fetchPriority = fetchPriority;
        photo.src = mediaUrls[index];
        photoCache.set(index, photo);
      }
      const photo = photoCache.get(index);
      if (!photo.complete && fetchPriority === "high") photo.fetchPriority = "high";
      return photo;
    }

    function decodePhoto(photo) {
      if (!photo.naturalWidth) {
        return Promise.reject(new Error("A community post photo could not be decoded."));
      }
      if (typeof photo.decode !== "function") return Promise.resolve(photo);
      if (!photoDecodePromises.has(photo)) {
        const decodePromise = photo.decode()
          .then(() => photo)
          .catch(error => {
            photoDecodePromises.delete(photo);
            throw error;
          });
        photoDecodePromises.set(photo, decodePromise);
      }
      return photoDecodePromises.get(photo);
    }

    function warmPhoto(photo) {
      const decodeWhenReady = () => decodePhoto(photo).catch(() => {});
      if (photo.complete) decodeWhenReady();
      else photo.addEventListener("load", decodeWhenReady, { once: true });
    }

    function loadPhoto(index) {
      const photo = getPhoto(index, "high");
      if (photo.complete) {
        return photo.naturalWidth
          ? decodePhoto(photo)
          : Promise.reject(new Error("A community post photo could not be loaded."));
      }
      return new Promise((resolve, reject) => {
        photo.addEventListener("load", () => resolve(photo), { once: true });
        photo.addEventListener("error", () => reject(new Error("A community post photo could not be loaded.")), { once: true });
      }).then(decodePhoto);
    }

    function preloadAdjacentPhotos(fetchPriority) {
      if (!carouselNearViewport) return;
      const bounds = media.getBoundingClientRect();
      const nextPriority = fetchPriority
        || (bounds.bottom > 0 && bounds.top < window.innerHeight ? "high" : "low");
      const adjacentIndexes = [activeIndex - 1, activeIndex + 1, activeIndex + 2];
      adjacentIndexes.forEach(index => {
        if (index < 0 || index >= mediaUrls.length) return;
        const priority = index > activeIndex ? nextPriority : "low";
        const photo = getPhoto(index, priority);
        warmPhoto(photo);
      });
    }

    function trimPhotoCache() {
      photoCache.forEach((photo, index) => {
        if (Math.abs(index - activeIndex) <= 1 || index === activeIndex + 2) return;
        photo.removeAttribute("src");
        photoCache.delete(index);
      });
    }

    function setCarouselFrameAspectRatio(aspectRatio) {
      carouselFrameAspectRatio = Math.max(aspectRatio, minimumCommunityCarouselAspectRatio);
      media.dataset.frameAspectRatio = String(carouselFrameAspectRatio);
      media.style.setProperty("--community-post-aspect-ratio", String(carouselFrameAspectRatio));
      if (image.naturalWidth) setImageFrameBackdrop(media, image, "var(--beige)");
    }

    async function readPhotoAspectRatio(url) {
      const response = await fetch(url, {
        headers: { Range: "bytes=0-65535" },
        priority: "low"
      });
      if (!response.ok) throw new Error(`Image size request failed (${response.status}).`);
      const contentLength = Number(response.headers.get("content-length"));
      if (response.status === 200 && contentLength > 65536) {
        await response.body?.cancel();
        throw new Error("The image server did not support a bounded size request.");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      const dimensions = readImageDimensions(bytes);
      if (!dimensions?.width || !dimensions?.height) {
        throw new Error("The image dimensions could not be read.");
      }
      return dimensions.width / dimensions.height;
    }

    function getMostCommonAspectRatio(ratios) {
      let mostCommonRatio = null;
      let mostCommonCount = 0;
      ratios.forEach(ratio => {
        if (!Number.isFinite(ratio) || ratio <= 0) return;
        const matchingCount = ratios.filter(candidate =>
          Number.isFinite(candidate) && Math.abs(candidate - ratio) / ratio <= 0.01
        ).length;
        if (matchingCount > mostCommonCount) {
          mostCommonRatio = ratio;
          mostCommonCount = matchingCount;
        }
      });
      return mostCommonRatio;
    }

    function startAspectRatioScan() {
      if (aspectRatioScanPromise) return aspectRatioScanPromise;
      aspectRatioScanPromise = (async () => {
        const ratios = new Array(mediaUrls.length);
        const failures = [];
        let nextIndex = 0;
        async function probePhotos() {
          while (nextIndex < mediaUrls.length) {
            const index = nextIndex;
            nextIndex += 1;
            try {
              ratios[index] = await readPhotoAspectRatio(mediaUrls[index]);
            } catch (error) {
              failures.push(error);
            }
          }
        }

        const workerCount = Math.min(2, mediaUrls.length);
        await Promise.all(Array.from({ length: workerCount }, () => probePhotos()));
        if (failures.length) {
          console.warn(`Could not inspect ${failures.length} carousel photo size(s); using the available dimensions.`, failures[0].error);
        }
        const mostCommonRatio = getMostCommonAspectRatio(ratios);
        if (mostCommonRatio) setCarouselFrameAspectRatio(mostCommonRatio);
      })();
      return aspectRatioScanPromise;
    }

    function scheduleAspectRatioScan() {
      if (aspectRatioScanScheduled || aspectRatioScanPromise) return;
      aspectRatioScanScheduled = true;
      const scanWhenIdle = () => {
        aspectRatioScanScheduled = false;
        if (!carouselNearViewport || !media.isConnected) return;
        if (isChangingPhoto) {
          window.setTimeout(scheduleAspectRatioScan, 500);
          return;
        }
        const nextPhoto = photoCache.get(activeIndex + 1);
        if (nextPhoto && !nextPhoto.complete) {
          nextPhoto.addEventListener("load", () => window.setTimeout(scheduleAspectRatioScan, 250), { once: true });
          nextPhoto.addEventListener("error", () => window.setTimeout(scheduleAspectRatioScan, 1000), { once: true });
          return;
        }
        startAspectRatioScan();
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(scanWhenIdle, { timeout: 4000 });
      } else {
        window.setTimeout(scanWhenIdle, 1500);
      }
    }

    function updateDots() {
      previousTapZone.disabled = activeIndex <= 0;
      nextTapZone.disabled = activeIndex >= mediaUrls.length - 1;
      [...dots.children].forEach((dot, slot) => {
        const photoIndex = activeIndex + slot - 3;
        const hasPhoto = photoIndex >= 0 && photoIndex < mediaUrls.length;
        dot.classList.toggle("is-placeholder", !hasPhoto);
        dot.disabled = !hasPhoto;
        if (!hasPhoto) {
          delete dot.dataset.photoIndex;
          dot.removeAttribute("aria-label");
          dot.removeAttribute("aria-current");
          dot.setAttribute("aria-hidden", "true");
          dot.classList.remove("active", "small", "smaller");
          return;
        }
        dot.removeAttribute("aria-hidden");
        dot.dataset.photoIndex = String(photoIndex);
        dot.setAttribute("aria-label", `Show photo ${photoIndex + 1} of ${mediaUrls.length}`);
        const distance = Math.abs(slot - 3);
        dot.classList.toggle("active", distance === 0);
        dot.classList.toggle("small", distance === 2);
        dot.classList.toggle("smaller", distance === 3);
        if (distance === 0) dot.setAttribute("aria-current", "true");
        else dot.removeAttribute("aria-current");
      });
    }

    for (let index = 0; index < 7; index += 1) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "carousel-dot";
      dot.addEventListener("click", () => {
        if (dot.dataset.photoIndex !== undefined) changePhoto(Number(dot.dataset.photoIndex));
      });
      dots.appendChild(dot);
    }

    function createUnderlay(index) {
      const underlay = getPhoto(index, "high");
      warmPhoto(underlay);
      underlay.className = "community-post-underlay";
      if (!underlay.complete || !underlay.naturalWidth) {
        underlay.classList.add("is-loading");
        underlay.addEventListener("load", () => {
          decodePhoto(underlay).then(
            () => underlay.classList.remove("is-loading"),
            (error) => console.warn("Could not decode a community carousel preview:", error)
          );
        }, { once: true });
      }
      underlay.alt = "";
      underlay.setAttribute("aria-hidden", "true");
      underlay.style.removeProperty("background-image");
      underlay.style.removeProperty("background-position");
      underlay.style.removeProperty("background-repeat");
      underlay.style.removeProperty("background-size");
      media.insertBefore(underlay, image);
      return underlay;
    }

    function setDragUnderlay(index) {
      if (index < 0 || index >= mediaUrls.length || index === activeIndex) {
        if (dragUnderlay) dragUnderlay.remove();
        dragUnderlay = null;
        dragTargetIndex = null;
        return;
      }
      if (dragTargetIndex === index && dragUnderlay) return;
      if (dragUnderlay) dragUnderlay.remove();
      dragTargetIndex = index;
      dragUnderlay = createUnderlay(index);
    }

    function clearDragStyles() {
      image.classList.remove(
        "is-dragging",
        "paper-away-dragged"
      );
      image.style.removeProperty("opacity");
      [
        "--paper-drag-x",
        "--paper-drag-y",
        "--paper-drag-rotation"
      ].forEach((property) => image.style.removeProperty(property));
    }

    function resetDrag() {
      const wasDragging = image.classList.contains("is-dragging");
      clearDragStyles();
      cancelDragUpdate();
      if (wasDragging) {
        isChangingPhoto = true;
        window.setTimeout(() => {
          if (dragUnderlay) dragUnderlay.remove();
          dragUnderlay = null;
          dragTargetIndex = null;
          isChangingPhoto = false;
        }, communityCarouselTransitionMs + 20);
      } else {
        if (dragUnderlay) dragUnderlay.remove();
        dragUnderlay = null;
        dragTargetIndex = null;
      }
    }

    function changePhoto(index) {
      if (index < 0 || index >= mediaUrls.length || index === activeIndex || isChangingPhoto) return;
      carouselNearViewport = true;
      isChangingPhoto = true;
      let underlay = dragTargetIndex === index ? dragUnderlay : null;
      if (!underlay || !underlay.isConnected) underlay = createUnderlay(index);
      if (dragUnderlay === underlay) {
        dragUnderlay = null;
        dragTargetIndex = null;
      }

      const exitClass = "paper-away-dragged";
      let transitionFinished = false;
      let transitionStarted = false;
      let imageSwapStarted = false;
      let nextImage = null;
      function finishChange() {
        if (!transitionFinished || !nextImage || !isChangingPhoto || imageSwapStarted) return;
        imageSwapStarted = true;
        activeIndex = index;
        setImageFrameBackdrop(media, nextImage, "var(--beige)");
        image.classList.add("is-resetting");
        image.src = nextImage.src;
        image.alt = `Photo ${activeIndex + 1} of ${mediaUrls.length}: ${post.caption || "Community post"}`;
        image.classList.remove(exitClass);
        clearDragStyles();
        dragUnderlay = null;
        dragTargetIndex = null;
        updateDots();
        const displayedImageReady = typeof image.decode === "function"
          ? image.decode()
          : Promise.resolve();
        displayedImageReady.then(() => {
          if (!isChangingPhoto) return;
          image.classList.remove("is-resetting");
          image.classList.add("is-restoring");
          let visualSwapTimer = 0;
          function finishVisualSwap() {
            if (!isChangingPhoto) return;
            window.clearTimeout(visualSwapTimer);
            image.removeEventListener("animationend", onVisualSwapAnimationEnd);
            underlay.remove();
            image.classList.remove("is-restoring");
            isChangingPhoto = false;
            trimPhotoCache();
            preloadAdjacentPhotos();
          }
          function onVisualSwapAnimationEnd(event) {
            if (event.target === image && event.animationName === "community-post-image-reveal") {
              finishVisualSwap();
            }
          }
          image.addEventListener("animationend", onVisualSwapAnimationEnd);
          visualSwapTimer = window.setTimeout(finishVisualSwap, communityCarouselTransitionMs);
        }).catch((error) => {
          if (!isChangingPhoto) return;
          console.error("Could not decode the displayed community carousel photo:", error);
          setStatus("A community post photo could not be displayed.", true);
          underlay.remove();
          image.classList.remove("is-resetting");
          isChangingPhoto = false;
        });
      }

      function startTransition() {
        if (transitionStarted || !isChangingPhoto) return;
        transitionStarted = true;
        image.style.removeProperty("opacity");
        image.classList.remove("is-dragging");
        image.classList.add(exitClass);
        window.setTimeout(() => {
          transitionFinished = true;
          finishChange();
        }, communityCarouselTransitionMs);
      }

      startTransition();
      loadPhoto(index)
        .then((photo) => {
          nextImage = photo;
          underlay.classList.remove("is-loading");
          finishChange();
        })
        .catch((error) => {
          if (!isChangingPhoto) return;
          image.classList.remove(exitClass);
          clearDragStyles();
          underlay.remove();
          dragUnderlay = null;
          dragTargetIndex = null;
          isChangingPhoto = false;
          console.error("Could not load community carousel photo:", error);
          setStatus("A community post photo could not be loaded.", true);
        });
    }

    function startDrag(x, y) {
      if (isChangingPhoto) return false;
      pointerStart = { x, y, deltaX: 0, deltaY: 0, targetIndex: null };
      return true;
    }

    function updateDrag(x, y) {
      if (!pointerStart || isChangingPhoto) return;
      const deltaX = x - pointerStart.x;
      const deltaY = y - pointerStart.y;
      if (Math.hypot(deltaX, deltaY) < 3) return;

      const horizontalDrag = Math.abs(deltaX) >= Math.abs(deltaY);
      const targetIndex = horizontalDrag
        ? activeIndex + (deltaX < 0 ? 1 : -1)
        : activeIndex + 1;
      pointerStart.deltaX = deltaX;
      pointerStart.deltaY = deltaY;
      pointerStart.targetIndex = targetIndex;
      setDragUnderlay(targetIndex);

      const dragProgress = Math.min(0.28,
        Math.hypot(deltaX, deltaY) / Math.max(1, media.clientWidth * 0.18) * 0.28
      );
      image.style.opacity = String(1 - dragProgress);
      image.classList.add("is-dragging");
    }

    function queueDragUpdate(x, y) {
      pendingDragPosition = { x, y };
      if (dragUpdateFrame) return;
      dragUpdateFrame = window.requestAnimationFrame(() => {
        dragUpdateFrame = 0;
        const position = pendingDragPosition;
        pendingDragPosition = null;
        if (position) updateDrag(position.x, position.y);
      });
    }

    function flushDragUpdate(x, y) {
      if (dragUpdateFrame) window.cancelAnimationFrame(dragUpdateFrame);
      dragUpdateFrame = 0;
      pendingDragPosition = null;
      updateDrag(x, y);
    }

    function cancelDragUpdate() {
      if (dragUpdateFrame) window.cancelAnimationFrame(dragUpdateFrame);
      dragUpdateFrame = 0;
      pendingDragPosition = null;
    }

    function finishDrag(x, y) {
      if (!pointerStart) return;
      flushDragUpdate(x, y);
      const drag = pointerStart;
      pointerStart = null;
      const distance = Math.hypot(drag.deltaX, drag.deltaY);
      const threshold = Math.max(48, Math.min(media.clientWidth, media.clientHeight) * 0.18);
      if (distance >= threshold && drag.targetIndex >= 0 && drag.targetIndex < mediaUrls.length) {
        changePhoto(drag.targetIndex);
      } else {
        resetDrag();
      }
    }

    media.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch") return;
      if (event.target instanceof Element && event.target.closest(".community-post-music-toggle")) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (startDrag(event.clientX, event.clientY)) media.setPointerCapture(event.pointerId);
    });
    media.addEventListener("pointermove", (event) => {
      if (event.pointerType !== "touch") queueDragUpdate(event.clientX, event.clientY);
    });
    media.addEventListener("pointerup", (event) => {
      if (event.pointerType !== "touch") finishDrag(event.clientX, event.clientY);
    });
    media.addEventListener("pointercancel", (event) => {
      if (event.pointerType === "touch") return;
      pointerStart = null;
      resetDrag();
    });

    let touchStart = null;
    let touchHoldTimer = 0;
    function clearTouchHoldTimer() {
      if (touchHoldTimer) window.clearTimeout(touchHoldTimer);
      touchHoldTimer = 0;
    }

    media.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 1 || isChangingPhoto) return;
      if (event.target instanceof Element && event.target.closest(".community-post-music-toggle")) return;
      const touch = event.touches[0];
      touchStart = { x: touch.clientX, y: touch.clientY, dragArmed: false, dragStarted: false };
      touchHoldTimer = window.setTimeout(() => {
        if (touchStart) touchStart.dragArmed = true;
      }, 350);
    }, { passive: true });

    media.addEventListener("touchmove", (event) => {
      if (!touchStart || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const deltaX = touch.clientX - touchStart.x;
      const deltaY = touch.clientY - touchStart.y;
      if (!touchStart.dragArmed && Math.hypot(deltaX, deltaY) > 8) {
        if (Math.abs(deltaX) > Math.abs(deltaY) * 1.1) {
          touchStart.dragArmed = true;
          clearTouchHoldTimer();
        } else {
          clearTouchHoldTimer();
          touchStart = null;
          return;
        }
      }
      if (!touchStart.dragArmed) return;
      event.preventDefault();
      if (!touchStart.dragStarted) {
        if (!startDrag(touchStart.x, touchStart.y)) return;
        touchStart.dragStarted = true;
      }
      queueDragUpdate(touch.clientX, touch.clientY);
    }, { passive: false });

    media.addEventListener("touchend", (event) => {
      clearTouchHoldTimer();
      const startedDrag = touchStart && touchStart.dragStarted;
      touchStart = null;
      if (!startedDrag || !event.changedTouches.length) return;
      const touch = event.changedTouches[0];
      finishDrag(touch.clientX, touch.clientY);
    });

    media.addEventListener("touchcancel", () => {
      clearTouchHoldTimer();
      touchStart = null;
      pointerStart = null;
      resetDrag();
    });

    media.appendChild(image);
    media.append(previousTapZone, nextTapZone);
    addImageErrorHandler(image, media, "A community post photo could not be loaded.");
    image.addEventListener("load", () => preloadAdjacentPhotos(), { once: true });
    updateDots();

    let audio = null;
    let musicToggle = null;
    let audioSegment = null;
    if (post.audioUrl) {
      const startSeconds = Number(post.audioStartSeconds);
      const endSeconds = Number(post.audioEndSeconds);
      if (Number.isFinite(startSeconds) && Number.isFinite(endSeconds) &&
        startSeconds >= 0 && endSeconds > startSeconds) {
        audioSegment = { start: startSeconds, end: endSeconds };
      }
      audio = document.createElement(post.audioIsVideo ? "video" : "audio");
      audio.className = "community-post-audio";
      audio.loop = !audioSegment;
      audio.preload = "none";
      if (post.audioIsVideo) audio.playsInline = true;
      audio.setAttribute("aria-label", "Community post background music");
      audio.src = post.audioUrl;
      musicToggle = document.createElement("button");
      musicToggle.type = "button";
      musicToggle.className = "community-post-music-toggle";
      musicToggle.hidden = false;
      if (musicPromptActive) musicToggle.classList.add("is-prompting");
      musicToggle.setAttribute("aria-label", "Play background music");
      musicToggle.setAttribute("aria-pressed", "false");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      use.setAttribute("href", "#icon-muted");
      svg.appendChild(use);
      musicToggle.appendChild(svg);
      media.appendChild(musicToggle);
      audio.addEventListener("error", () => {
        musicToggle.hidden = false;
        setStatus("The background music for a post could not be loaded.", true);
      }, { once: true });
    }
    return {
      media,
      dots,
      audio,
      musicToggle,
      audioSegment,
      prepareForViewport(fetchPriority) {
        carouselNearViewport = true;
        preloadAdjacentPhotos(fetchPriority);
        scheduleAspectRatioScan();
      }
    };
  }

  let musicEnabledForVisit = false;
  let musicControlsActivatedForVisit = false;
  let musicPlaybackSuspended = document.visibilityState === "hidden";
  let musicPromptActive = true;
  let musicPromptTimer = window.setTimeout(() => {
    musicPromptActive = false;
    musicPlayers.forEach((player) => player.toggle.classList.remove("is-prompting"));
  }, 5000);

  function setMusicEnabledForVisit(enabled) {
    musicEnabledForVisit = enabled;
    musicPlayers.forEach((player) => {
      player.audio.muted = !enabled;
      if (!enabled) player.audio.pause();
      updateMusicToggle(player);
    });
  }

  function activateMusicControlsForVisit() {
    if (musicControlsActivatedForVisit) return;
    musicControlsActivatedForVisit = true;
    musicPromptActive = false;
    window.clearTimeout(musicPromptTimer);
    musicPlayers.forEach((player) => {
      player.toggle.classList.remove("is-prompting");
    });
  }

  function stopAppAudio() {
    musicPlaybackSuspended = true;
    setMusicEnabledForVisit(false);
    pauseOtherMusic(null);
    diaryMusicMuted = true;
    pauseDiaryMusic();
    diaryViewerMedia.querySelectorAll("video").forEach(video => video.pause());
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") stopAppAudio();
  });
  document.addEventListener("freeze", stopAppAudio);
  window.addEventListener("pagehide", stopAppAudio);

  const musicPlayers = new Set();
  let activeMusicPlayer = null;
  window.pauseCommunityMusic = () => pauseOtherMusic(null);
  window.resumeVisibleCommunityMusic = () => {
    const visiblePlayer = [...musicPlayers].find(player => {
      const bounds = player.media.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < window.innerHeight &&
        bounds.right > 0 && bounds.left < window.innerWidth;
    });
    if (visiblePlayer) playBackgroundMusic(visiblePlayer);
  };

  function updateMusicToggle(player) {
    const isMuted = !musicEnabledForVisit;
    const isPlayingAudibly = !player.audio.paused && !player.audio.muted;
    const label = isMuted
      ? "Unmute background music on all posts"
      : "Mute background music on all posts";
    player.toggle.setAttribute("aria-label", label);
    player.toggle.setAttribute("aria-pressed", String(!isMuted));
    player.toggle.title = label;
    player.toggle.querySelector("use").setAttribute("href", isPlayingAudibly ? "#icon-volume" : "#icon-muted");
  }

  function pauseOtherMusic(currentPlayer) {
    musicPlayers.forEach((player) => {
      if (player !== currentPlayer) player.audio.pause();
    });
  }

  async function playBackgroundMusic(player) {
    if (musicPlaybackSuspended || !musicEnabledForVisit || !player.isFullyVisible) return;
    pauseOtherMusic(player);
    player.audio.muted = !musicEnabledForVisit;
    activeMusicPlayer = player;
    if (player.segment &&
      (player.audio.currentTime < player.segment.start || player.audio.currentTime >= player.segment.end)) {
      player.audio.currentTime = player.segment.start;
    }
    try {
      await player.audio.play();
      updateMusicToggle(player);
    } catch (error) {
      if (error.name === "NotAllowedError" && !player.audio.muted) {
        player.audio.muted = true;
        updateMusicToggle(player);
        try {
          await player.audio.play();
        } catch (mutedError) {
          if (mutedError.name !== "NotAllowedError" && mutedError.name !== "AbortError") {
            console.error("Could not start muted community post music:", mutedError);
            setStatus("Background music could not be played. Use the music button to try again.", true);
          }
          activeMusicPlayer = null;
        }
        return;
      }
      if (error.name !== "NotAllowedError" && error.name !== "AbortError") {
        console.error("Could not play community post music:", error);
        setStatus("Background music could not be played. Use the music button to try again.", true);
      }
      activeMusicPlayer = null;
      updateMusicToggle(player);
    }
  }

  function setupBackgroundMusic(media, audio, toggle, segment) {
    const player = { media, audio, toggle, segment, isFullyVisible: false, observer: null };
    musicPlayers.add(player);
    audio.muted = !musicEnabledForVisit;
    updateMusicToggle(player);

    if (player.segment) {
      const setSegmentDuration = () => {
        if (!Number.isFinite(audio.duration) || audio.duration <= player.segment.start) {
          toggle.disabled = true;
          setStatus("The selected music segment is outside this file's duration.", true);
          return;
        }
        if (player.segment.end > audio.duration + 0.25) {
          toggle.disabled = true;
          setStatus("The selected music segment is outside this file's duration.", true);
          return;
        }
        player.segment.end = Math.min(player.segment.end, audio.duration);
        if (audio.currentTime < player.segment.start || audio.currentTime >= player.segment.end) {
          audio.currentTime = player.segment.start;
        }
      };
      audio.addEventListener("loadedmetadata", setSegmentDuration, { once: true });
      if (audio.readyState >= 1) setSegmentDuration();
      audio.addEventListener("timeupdate", () => {
        if (audio.currentTime >= player.segment.end) audio.currentTime = player.segment.start;
      });
      audio.addEventListener("ended", () => {
        audio.currentTime = player.segment.start;
        playBackgroundMusic(player);
      });
    }

    audio.addEventListener("play", () => updateMusicToggle(player));
    audio.addEventListener("pause", () => {
      updateMusicToggle(player);
      if (activeMusicPlayer === player) activeMusicPlayer = null;
    });
    audio.addEventListener("volumechange", () => updateMusicToggle(player));
    toggle.addEventListener("click", async () => {
      musicPlaybackSuspended = false;
      activateMusicControlsForVisit();
      setMusicEnabledForVisit(!musicEnabledForVisit);
      if (audio.paused && player.isFullyVisible) {
        await playBackgroundMusic(player);
      }
    });

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          player.isFullyVisible = entry.isIntersecting && entry.intersectionRatio >= 0.99;
          if (player.isFullyVisible) {
            if (activeMusicPlayer !== player || audio.paused) playBackgroundMusic(player);
          } else if (activeMusicPlayer === player) {
            audio.pause();
          }
        });
      }, { threshold: [0, 0.99] });
      player.observer = observer;
      observer.observe(media);
    } else {
      player.isFullyVisible = true;
      playBackgroundMusic(player);
    }
  }

  function makePost(post) {
    const card = document.createElement("article");
    card.className = "post-card";
    card.dataset.postId = String(post.id);
    card.id = `community-post-${String(post.id || "item").replace(/[^a-zA-Z0-9_-]/g, "")}`;
    card.setAttribute("aria-label", `Community post by ${post.author || "Ascoville Youth"}`);

    const header = document.createElement("header");
    header.className = "post-header";
    const author = document.createElement("div");
    author.className = "post-author";
    const avatar = document.createElement("span");
    avatar.className = "avatar community-post-avatar";
    avatar.dataset.author = post.author || "Ascoville Youth";
    setCommunityPostAvatar(avatar, avatar.dataset.author);
    avatar.setAttribute("aria-hidden", "true");
    const authorDetails = document.createElement("div");
    const authorName = document.createElement("strong");
    authorName.textContent = post.author || "Ascoville Youth";
    const location = document.createElement("span");
    location.textContent = "Ascoville";
    authorDetails.append(authorName, location);
    author.append(avatar, authorDetails);
    header.append(author);

    const content = document.createElement("div");
    content.className = "post-content";
    const caption = document.createElement("p");
    caption.className = "caption";
    const captionAuthor = document.createElement("strong");
    captionAuthor.textContent = post.author || "Ascoville Youth";
    const captionDescription = document.createElement("span");
    captionDescription.className = "caption-description";
    captionDescription.textContent = ` ${post.caption || ""}`;
    caption.append(captionAuthor, captionDescription);
    content.appendChild(caption);

    const dateLabel = formatDate(post.createdAt);
    if (dateLabel) {
      const date = document.createElement("time");
      date.className = "community-post-date";
      date.dateTime = new Date(post.createdAt).toISOString();
      date.textContent = dateLabel;
      content.appendChild(date);
    }

    card.append(header, content);
    return card;
  }

  function renderCommunityPosts(posts) {
    const nextRenderedPosts = new Map();
    const cards = posts.map(post => {
      const key = String(post.id);
      const fingerprint = JSON.stringify(post);
      const previous = renderedCommunityPosts.get(key);
      const card = previous?.fingerprint === fingerprint
        ? previous.card
        : makePost(post);
      nextRenderedPosts.set(key, { fingerprint, card });
      return card;
    });

    renderedCommunityPosts.forEach((previous, key) => {
      if (nextRenderedPosts.get(key)?.card !== previous.card) cleanupCommunityPostCard(previous.card);
    });
    cards.forEach((card, index) => {
      const current = feed.children[index];
      if (current !== card) feed.insertBefore(card, current || null);
    });
    while (feed.children.length > cards.length) feed.lastElementChild.remove();

    renderedCommunityPosts.clear();
    nextRenderedPosts.forEach((entry, key) => renderedCommunityPosts.set(key, entry));
  }

  function cleanupCommunityPostCard(card) {
    const media = card.querySelector(".community-post-media");
    if (media) {
      communityPostImageObserver?.unobserve(media);
      communityPostVisibilityObserver?.unobserve(media);
      communityCarouselPreloaders.delete(media);
    }
    musicPlayers.forEach((player) => {
      if (!card.contains(player.media)) return;
      player.observer?.disconnect();
      player.audio.pause();
      player.audio.removeAttribute("src");
      musicPlayers.delete(player);
    });
    card.querySelectorAll("video").forEach((video) => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    });
  }

  function appendCommunityPosts(posts) {
    const fragment = document.createDocumentFragment();
    posts.forEach((post) => {
      const card = makePost(post, false);
      const key = String(post.id);
      renderedCommunityPosts.set(key, { fingerprint: JSON.stringify(post), card });
      fragment.appendChild(card);
    });
    feed.appendChild(fragment);
  }

  function updateCommunityFeedPagination() {
    const hasMore = Boolean(nextCommunityPostCursor);
    loadMoreButton.hidden = !hasMore;
    loadMoreButton.disabled = !communityFeedReady || communityFeedLoadingMore;
    loadMoreButton.textContent = communityFeedLoadingMore ? "Loading posts…" : "Load more posts";
    feedEnd.hidden = hasMore || feed.children.length === 0;
  }

  async function loadMoreCommunityPosts() {
    if (!communityFeedReady || communityFeedLoadingMore || !nextCommunityPostCursor) return;
    communityFeedLoadingMore = true;
    feed.setAttribute("aria-busy", "true");
    updateCommunityFeedPagination();
    setStatus("Loading more posts…", false);
    try {
      const page = await getCommunityPostsPage(nextCommunityPostCursor);
      appendCommunityPosts(page.posts);
      nextCommunityPostCursor = page.nextCursor;
      setStatus("", false);
    } catch (error) {
      console.error("Unable to load more community posts:", error);
      setStatus("Could not load more posts. Please try again.", true);
    } finally {
      communityFeedLoadingMore = false;
      communityFeedReady = true;
      feed.removeAttribute("aria-busy");
      updateCommunityFeedPagination();
    }
  }

  loadMoreButton.addEventListener("click", loadMoreCommunityPosts);

  async function callPublicApi(method, args, serviceName) {
    if (typeof window.ascovilleApiCall !== "function") {
      throw new Error(`${serviceName} is not configured.`);
    }
    return window.ascovilleApiCall(method, ...(Array.isArray(args) ? args : []));
  }

  async function getCommunityPostsPage(cursor = null) {
    const result = await callPublicApi(
      "getCommunityPosts",
      [{ limit: communityFeedPageSize, cursor }],
      "Community posts"
    );
    if (!result || !Array.isArray(result.posts) ||
      !(result.nextCursor === null || typeof result.nextCursor === "object")) {
      throw new Error("The community posts service returned unexpected data.");
    }
    return result;
  }

  async function getDiaryTopics() {
    const result = await callPublicApi("getDiaryTopics", [], "Youth Diary");
    if (!Array.isArray(result) || result.some(topic => !Array.isArray(topic.items))) {
      throw new Error("The Youth Diary service returned unexpected data.");
    }
    return result;
  }

  diaryStoryList.addEventListener("click", event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-diary-topic-id]");
    if (!button) return;
    const topic = diaryTopics.find(item => item.id === button.dataset.diaryTopicId);
    if (topic) openDiaryTopic(topic);
  });
  document.querySelector("#diary-viewer-close").addEventListener("click", closeDiaryViewer);
  const finishDiarySwipe = (x, y) => {
    if (!diarySwipeStart) return false;
    const deltaX = x - diarySwipeStart.x;
    const deltaY = y - diarySwipeStart.y;
    diarySwipeStart = null;
    if (Math.abs(deltaX) < 32 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return false;
    diarySuppressTapUntil = Date.now() + 600;
    navigateDiaryTopic(deltaX < 0 ? 1 : -1);
    return true;
  };
  if ("PointerEvent" in window) {
    diaryViewerMedia.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.pointerType === "mouse" && event.button !== 0 ||
          event.target instanceof Element && event.target.closest("video")) {
        diaryPointerSwipeStart = null;
        return;
      }
      diaryPointerSwipeStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
      if (event.isTrusted && typeof diaryViewerMedia.setPointerCapture === "function") {
        diaryViewerMedia.setPointerCapture(event.pointerId);
      }
    });
    diaryViewerMedia.addEventListener("pointerup", event => {
      if (!diaryPointerSwipeStart || diaryPointerSwipeStart.pointerId !== event.pointerId) return;
      const start = diaryPointerSwipeStart;
      diaryPointerSwipeStart = null;
      diarySwipeStart = start;
      if (finishDiarySwipe(event.clientX, event.clientY)) diaryIgnoreTouchUntil = Date.now() + 600;
    });
    diaryViewerMedia.addEventListener("pointercancel", event => {
      if (diaryPointerSwipeStart?.pointerId === event.pointerId) diaryPointerSwipeStart = null;
    });
  }
  diaryViewerMedia.addEventListener("touchstart", event => {
    if (Date.now() < diaryIgnoreTouchUntil || event.touches.length !== 1 ||
        event.target instanceof Element && event.target.closest("video")) {
      diarySwipeStart = null;
      return;
    }
    const touch = event.touches[0];
    diarySwipeStart = { x: touch.clientX, y: touch.clientY };
  }, { passive: true });
  diaryViewerMedia.addEventListener("touchend", event => {
    if (!event.changedTouches.length) return;
    if (Date.now() < diaryIgnoreTouchUntil) {
      diarySwipeStart = null;
      return;
    }
    const touch = event.changedTouches[0];
    finishDiarySwipe(touch.clientX, touch.clientY);
  }, { passive: true });
  diaryViewerMedia.addEventListener("touchcancel", () => {
    diarySwipeStart = null;
  }, { passive: true });
  diaryViewerMedia.addEventListener("click", event => {
    if (Date.now() < diarySuppressTapUntil) {
      diarySuppressTapUntil = 0;
      return;
    }
    if (!currentDiaryTopic || currentDiaryTopic.items[currentDiaryIndex]?.mediaType !== "image") return;
    const bounds = diaryViewerMedia.getBoundingClientRect();
    navigateDiaryStory(event.clientX < bounds.left + bounds.width / 2 ? -1 : 1);
  });
  document.addEventListener("keydown", event => {
    if (!diaryViewer.open || !currentDiaryTopic ||
        currentDiaryTopic.items[currentDiaryIndex]?.mediaType !== "image") return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      navigateDiaryStory(event.key === "ArrowLeft" ? -1 : 1);
    }
  });
  diaryViewer.addEventListener("close", () => {
    window.clearTimeout(diaryAdvanceTimer);
    diaryAdvanceTimer = 0;
    clearDiaryImagePreloads();
    pauseDiaryMusic();
    diaryViewerMedia.querySelectorAll("video").forEach(video => video.pause());
    diaryViewer.classList.remove("is-video");
    currentDiaryTopic = null;
    currentDiaryTopicIndex = -1;
    window.resumeVisibleCommunityMusic?.();
  });
  diaryViewer.addEventListener("click", event => {
    if (event.target === diaryViewer) closeDiaryViewer();
  });
  diaryViewerMusic.addEventListener("click", async () => {
    if (!diaryAudio) return;
    if (diaryAudio.paused) {
      diaryMusicMuted = false;
      diaryAudio.muted = false;
      try {
        await diaryAudio.play();
      } catch (error) {
        handleDiaryMusicPlayError(error);
      }
    } else {
      diaryMusicMuted = !diaryMusicMuted;
      diaryAudio.muted = diaryMusicMuted;
    }
    updateDiaryMusicButton();
  });

  window.YouthDeviceCache.load("home.diary-topics.d1-text-only", getDiaryTopics, {
    onData(topics) {
      diaryTopics = topics;
      renderDiaryTopics();
    },
    onRefreshError() {
      setDiaryFeedStatus("Offline. Showing saved Youth Diary topics.", false);
    }
  }).catch(error => {
    console.error("Unable to load Youth Diary topics:", error);
    setDiaryFeedStatus("Youth Diary is temporarily unavailable. Please reload the page to try again.", true);
  });

  renderDiaryProfileImage("");

  feed.setAttribute("aria-busy", "true");
  setStatus("Loading community posts…", false);
  window.YouthDeviceCache.load("home.community-posts.d1-text-only", () => getCommunityPostsPage(), {
    onData(page) {
      renderCommunityPosts(page.posts);
      nextCommunityPostCursor = page.nextCursor;
      feed.removeAttribute("aria-busy");
      updateCommunityFeedPagination();
      if (!page.posts.length) setStatus("No community posts yet. Check back soon!", false);
      else setStatus("", false);
    },
    onRefreshError() {
      communityFeedReady = true;
      feed.removeAttribute("aria-busy");
      updateCommunityFeedPagination();
      setStatus("Offline. Showing saved community posts.", false);
    },
    onFresh() {
      communityFeedReady = true;
      updateCommunityFeedPagination();
    }
  }).catch((error) => {
    console.error("Unable to load community posts:", error);
    communityFeedReady = true;
    feed.removeAttribute("aria-busy");
    updateCommunityFeedPagination();
    setStatus("Community posts are temporarily unavailable. Please reload the page to try again.", true);
  });
})();
