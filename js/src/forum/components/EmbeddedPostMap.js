import { dragToken, pointStyle } from '../mapOrientation.mjs';
import { reconcileTokens } from '../reconcileTokens.mjs';
import { terminalMoveError } from '../tokenMoveConflict.mjs';
import Component from 'flarum/common/Component';
import { endpoint, displayError } from '../api';
import { normalizeMapResponse, normalizeToken, resourceBody } from '../apiResponse.mjs';
import { LatestTokenMoveQueue } from '../tokenMoveQueue.mjs';
import { FALLBACK_IMAGE, gridMetrics, snapToCellCenter, validImageSize } from '../gridGeometry.mjs';
import MapBoard from './MapBoard';
import MapSessionControls from './MapSessionControls';
import { postMapSync } from '../sharedPostMapSync';
import { canDragPostToken } from '../inlineTokenPermission.mjs';

let embedSequence = 0;

// Interactive post map: all movement writes go through a post-scoped,
// visibility-checked route. The staff editor uses a separate API.
export default class EmbeddedPostMap extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.postId = String(vnode.attrs.postId);
    this.bodyId = 'chak-map-body-' + (++embedSequence);
    this.collapsed = vnode.attrs.startsCollapsed === true;
    this.nearVisible = false;
    this.refreshOnOpen = false;
    this.map = null;
    this.loading = false;
    this.requested = false;
    this.unavailable = false;
    this.removed = false;
    this.imageUrl = null;
    this.imageDimensions = FALLBACK_IMAGE;
    this.imageStatus = 'loading';
    this.dragging = null;
    this.moveError = '';
    this.syncError = '';
    this.reviewError = '';
    this.reviewing = false;
    this.moveRequests = [];
    this.session = {};
    this.canReview = false;
    this.previewRequestId = null;
    this.syncEpoch = 0;
    this.serverCanManage = null;
    this.moves = new LatestTokenMoveQueue(
      async (id, coords, confirmed) => {
        const response = await app.request({
          method: 'POST',
          url: endpoint(`chak-map-embeds/${this.postId}/tokens/${id}/move`),
          body: resourceBody('chak-tokens', { ...coords, moveVersion: confirmed.moveVersion }),
          errorHandler: () => {},
        });
        return { ...normalizeToken(response.data), moveRequest: response.meta?.moveRequest };
      },
      {
        onSuccess: (id, saved) => {
          const token = this.map?.tokens.find(item => String(item.id) === String(id));
          if (token && saved?.moveVersion) {
            token.moveVersion = saved.moveVersion;
            if (saved.moveRequest) {
              this.map.requiresMoveApproval = true;
              this.setMoveRequest(saved.moveRequest);
            }
            if ((saved.moveRequest || (this.map.requiresMoveApproval && !this.canManageTokens()))
                && String(this.dragging?.token.id) !== String(id)) {
              token.x = saved.x;
              token.y = saved.y;
            }
          }
          this.moveError = '';
        },
        onFailure: (id, lastConfirmed, error) => {
          if (this.removed) return;
          if (terminalMoveError(error) && String(this.dragging?.token.id) === String(id)) {
            this.endDrag({ pointerId: this.dragging.pointerId }, true);
          }
          const token = this.map?.tokens.find((item) => String(item.id) === String(id));
          if (token && String(this.dragging?.token.id) !== String(id)) {
            token.x = lastConfirmed.x;
            token.y = lastConfirmed.y;
            if (lastConfirmed.moveVersion) token.moveVersion = lastConfirmed.moveVersion;
          }
          this.moveError = 'Не удалось переместить фишку: ' + displayError(error);
        },
        onDrained: () => {
          if (this.refreshOnOpen && !this.collapsed) void this.load(true);
          this.requestRedraw();
        },
      }
    );
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.syncRegistration = postMapSync().register(this.postId, {
      isBusy: () => this.loading || this.reviewing || !!this.dragging || this.moves.hasPending(),
      epoch: () => this.syncEpoch,
      apply: snapshot => this.applySnapshot(snapshot),
      onError: error => {
        if (error.status === 403 || error.status === 404) this.applySnapshot({ available: false });
        else {
          this.syncError = 'Не удалось обновить позиции. Повторяем автоматически…';
          this.requestRedraw();
        }
      },
    });
    // Do not fetch remote images or full map/token payloads until a post is
    // near the viewport. Many posts in a thread need no map requests.
    if ('IntersectionObserver' in window) {
      this.observer = new IntersectionObserver((entries) => {
        const visible = entries.some(entry => entry.isIntersecting);
        this.nearVisible = visible;
        this.syncRegistration.setActive(visible && !this.collapsed);
        if (visible && !this.collapsed && (!this.requested || this.refreshOnOpen)) void this.load();
      }, { rootMargin: '250px 0px' });
      this.observer.observe(vnode.dom);
    } else {
      this.nearVisible = true;
      this.syncRegistration.setActive(!this.collapsed);
      if (!this.collapsed) this.load();
    }
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.removed = true;
    this.observer?.disconnect();
    this.syncRegistration?.remove();
    this.detachDragListeners();
  }

  requestRedraw() {
    if (this.removed) return;
    this.attrs.invalidateParent?.();
    m.redraw();
  }

  applySnapshot(snapshot) {
    if (this.removed || this.collapsed) return;
    let changed = this.syncError !== '';
    this.syncError = '';
    if (!snapshot.available) {
      changed = changed || this.map !== null || !this.unavailable;
      this.map = null;
      this.unavailable = true;
      this.moveRequests = [];
      this.canReview = false;
      this.session = {};
    } else if (!this.map || String(this.map.id) !== String(snapshot.mapId)) {
      this.map = null;
      void this.load(true);
      this.requestRedraw();
      return;
    } else {
      const tokens = reconcileTokens(this.map.tokens, snapshot.tokens);
      const canManage = snapshot.canManageMaps === true;
      const requiresApproval = snapshot.requiresMoveApproval === true;
      const canReview = snapshot.canReviewMoves === true;
      const requests = snapshot.moveRequests ?? [];
      const scene = snapshot.scene ?? [];
      const rotation = snapshot.rotation ?? 0;
      const gridSize = snapshot.gridSize ?? this.map.gridSize;
      const gridEnabled = snapshot.gridEnabled ?? this.map.gridEnabled;
      const background = snapshot.backgroundUrl ?? this.map.backgroundUrl;
      const canAssign = this.session.canAssign && canManage;
      const session = {
        ...this.session,
        ...snapshot.session,
        canAssign: !!canAssign,
        canEdit: !!canAssign || snapshot.session?.canEdit === true,
        gmUsername: canAssign ? this.session.gmUsername : '',
      };
      changed = changed || tokens !== this.map.tokens || this.serverCanManage !== canManage || this.unavailable
        || this.map.requiresMoveApproval !== requiresApproval || this.canReview !== canReview
        || JSON.stringify(this.moveRequests) !== JSON.stringify(requests)
        || JSON.stringify(this.session) !== JSON.stringify(session)
        || JSON.stringify(this.map.scene) !== JSON.stringify(scene)
        || this.map.gridSize !== gridSize || this.map.gridEnabled !== gridEnabled
        || this.map.rotation !== rotation || this.map.backgroundUrl !== background;
      this.map.tokens = tokens;
      this.map.backgroundUrl = background;
      this.map.scene = scene;
      this.map.rotation = rotation;
      this.map.gridSize = gridSize;
      this.map.gridEnabled = gridEnabled;
      this.loadImage(background);
      this.map.requiresMoveApproval = requiresApproval;
      this.moveRequests = requests;
      this.session = session;
      this.canReview = canReview;
      this.serverCanManage = canManage;
      this.unavailable = false;
    }
    if (changed) this.requestRedraw();
  }

  async load(silent = false) {
    // An in-flight refresh must not overwrite a local drag or queued write.
    if (this.loading || this.removed || this.collapsed || this.reviewing || this.dragging || this.moves.hasPending()) return;
    this.refreshOnOpen = false;
    const epoch = ++this.syncEpoch;
    this.requested = true;
    this.loading = true;
    this.unavailable = false;
    try {
      const response = await app.request({
        method: 'GET',
        url: endpoint(`chak-map-embeds/${this.postId}`),
        ...(silent ? { background: true, errorHandler: () => {} } : {}),
      });
      const result = normalizeMapResponse(response);
      if (!Array.isArray(result.tokens)) throw new Error('Map tokens were missing');
      if (this.removed || this.syncEpoch !== epoch || this.dragging || this.moves.hasPending()) return;
      this.map = result;
      this.moveRequests = response.meta?.moveRequests ?? [];
      this.canReview = response.meta?.canReviewMoves === true;
      this.serverCanManage = response.meta?.canManageMaps ?? null;
      this.session = response.meta?.session ?? {};
      this.loadImage(result.backgroundUrl);
    } catch (_error) {
      // Keep forbidden, hidden, deleted or unreachable maps out of the post.
      // Never echo API details or identifiers to the viewer.
      if (!this.removed && this.syncEpoch === epoch) {
        this.map = null;
        this.unavailable = true;
      }
    } finally {
      this.loading = false;
      if (this.refreshOnOpen && !this.collapsed) void this.load(true);
      this.requestRedraw();
    }
  }

  loadImage(url) {
    if (!url || this.imageUrl === url) return;
    this.imageUrl = url;
    this.imageStatus = 'loading';
    this.imageDimensions = FALLBACK_IMAGE;
    const img = new Image();
    img.onload = () => {
      if (this.removed || this.imageUrl !== url) return;
      if (validImageSize(img.naturalWidth, img.naturalHeight)) {
        this.imageDimensions = { width: img.naturalWidth, height: img.naturalHeight };
        this.imageStatus = 'ready';
      } else {
        this.imageStatus = 'error';
      }
      this.requestRedraw();
    };
    img.onerror = () => {
      if (this.removed || this.imageUrl !== url) return;
      this.imageStatus = 'error';
      this.requestRedraw();
    };
    img.src = url;
  }

  toggleCollapsed() {
    if (!this.collapsed) {
      if (this.dragging) this.endDrag({ pointerId: this.dragging.pointerId }, true);
      this.syncEpoch++;
      this.collapsed = true;
      this.map = null;
      this.unavailable = false;
      this.refreshOnOpen = false;
    } else {
      this.collapsed = false;
      this.refreshOnOpen = true;
      void this.load(true);
    }
    this.syncRegistration?.setActive(this.nearVisible && !this.collapsed);
    this.requestRedraw();
  }

  canMoveToken(token) {
    if (this.session.paused && !this.canManageTokens()) return false;
    return canDragPostToken({
      actorId: app.session.user?.id(),
      canManageMaps: this.canManageTokens(),
      ownerUserId: token.ownerUserId,
    });
  }

  canManageTokens() {
    return this.serverCanManage ?? (app.forum.attribute('canManageChakMaps') === true);
  }

  detachDragListeners() {
    if (!this.moveListener) return;
    window.removeEventListener('pointermove', this.moveListener);
    window.removeEventListener('pointerup', this.endListener);
    window.removeEventListener('pointercancel', this.cancelListener);
    this.moveListener = null;
    this.endListener = null;
    this.cancelListener = null;
  }

  beginDrag(event, token) {
    if (this.dragging || this.reviewing || !this.canMoveToken(token) || !this.map) return;
    this.syncEpoch += 1;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.closest('.ChakMap-canvas')?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    this.dragging = {
      angle: this.map.rotation,
      token,
      pointerId: event.pointerId,
      element: event.currentTarget,
      rect,
      origX: token.x,
      origY: token.y,
      moveVersion: token.moveVersion,
    };
    event.currentTarget.classList.add('is-dragging');
    this.moveListener = (e) => this.moveDrag(e);
    this.endListener = (e) => this.endDrag(e, false);
    this.cancelListener = (e) => this.endDrag(e, true);
    window.addEventListener('pointermove', this.moveListener);
    window.addEventListener('pointerup', this.endListener);
    window.addEventListener('pointercancel', this.cancelListener);
  }

  moveDrag(event) {
    if (!this.dragging || event.pointerId !== this.dragging.pointerId) return;
    dragToken(this.dragging, event);
  }

  endDrag(event, cancelled) {
    if (!this.dragging || event.pointerId !== this.dragging.pointerId) return;
    const { token, element, origX, origY, moveVersion } = this.dragging;
    this.dragging = null;
    this.detachDragListeners();
    element.classList.remove('is-dragging');

    if (cancelled) {
      token.x = origX;
      token.y = origY;
    } else if (this.map.snapToGrid && this.map.gridEnabled && this.imageStatus === 'ready') {
      const metrics = gridMetrics(
        this.map.gridSize,
        this.map.gridOffsetX,
        this.map.gridOffsetY,
        this.imageDimensions
      );
      token.x = snapToCellCenter(token.x, metrics.width, metrics.cell, metrics.offsetX);
      token.y = snapToCellCenter(token.y, metrics.height, metrics.cell, metrics.offsetY);
    }

    if (!cancelled && (token.x !== origX || token.y !== origY)) {
      const target = { x: token.x, y: token.y };
      if (this.map.requiresMoveApproval && !this.canManageTokens()) {
        token.x = origX;
        token.y = origY;
      }
      this.moves.enqueue(
        token.id,
        target,
        { x: origX, y: origY, moveVersion }
      );
    }
    Object.assign(element.style, pointStyle(token, this.map.rotation));
    this.requestRedraw();
  }

  setMoveRequest(request) {
    this.moveRequests = [...this.moveRequests.filter(item => item.tokenId !== request.tokenId), request];
  }

  async reviewMove(request, decision) {
    if (this.reviewing || this.dragging || this.moves.hasPending()) return;
    this.reviewing = true;
    this.reviewError = '';
    this.syncEpoch++;
    this.requestRedraw();
    try {
      const response = await app.request({
        method: 'PATCH',
        url: endpoint(`chak-map-embeds/${this.postId}/tokens/${request.tokenId}/move-requests/${request.id}`),
        body: resourceBody('chak-token-move-requests', { decision }),
        errorHandler: () => {},
      });
      if (!this.map || this.removed) return;
      const token = normalizeToken(response.data);
      this.map.tokens = this.map.tokens.map(item => Number(item.id) === token.id ? token : item);
      this.moveRequests = this.moveRequests.filter(item => item.id !== request.id);
    } catch (error) {
      this.reviewError = displayError(error);
    } finally {
      this.reviewing = false;
      if (this.refreshOnOpen && !this.collapsed) void this.load(true);
      postMapSync().wake();
      this.requestRedraw();
    }
  }

  async saveSpell(layer) {
    const map = this.map;
    const url = endpoint(`chak-maps/${map.id}`);
    // A session GM can review moves, but only global map editors have this
    // management endpoint. Read the current version before appending a layer.
    const latest = normalizeMapResponse(await app.request({ url, method: 'GET', errorHandler: () => {} }));
    if (this.removed || this.map !== map || latest.rotation !== map.rotation || latest.gridSize !== map.gridSize
        || (latest.backgroundUrl !== map.backgroundUrl && !map.backgroundUrl.startsWith(latest.backgroundUrl + '?postId='))) {
      throw new Error('Карта изменилась. Обновите карту и проверьте расположение фигур.');
    }
    if (latest.scene.length >= 60) throw new Error('На карте уже 60 слоёв.');
    const result = await app.request({
      method: 'PATCH', url, errorHandler: () => {},
      body: resourceBody('chak-maps', { scene: [...latest.scene, layer], sceneVersion: latest.sceneVersion }),
    });
    if (this.map !== map || this.removed || !this.serverCanManage) return;
    this.syncEpoch++;
    this.map.scene = normalizeMapResponse(result).scene;
    this.requestRedraw();
  }

  movePanel(pending, preview) {
    const actorId = Number(app.session.user?.id());
    const feedback = { approved: 'Ход подтверждён', rejected: 'Ход отклонён', cancelled: 'Заявка устарела' };
    return (
      <>
        {this.canReview && <section className="ChakMoveReview" aria-label="Заявки на перемещение">
          <h4>Заявки на перемещение</h4>
          {pending.length === 0 ? <p className="ChakMaps-muted">Заявок пока нет.</p> : <ul>
            {pending.map(({ request, token }) => (
              <li key={request.id}>
                <strong>{token.name}</strong> {token.ownerUsername && <span>@{token.ownerUsername}</span>}
                <div className="ChakMoveReview-actions">
                  <button type="button" className="Button Button--small"
                    aria-pressed={preview?.request.id === request.id}
                    onclick={() => { this.previewRequestId = request.id; this.requestRedraw(); }}>Показать цель</button>
                  <button type="button" className="Button Button--small Button--primary"
                    disabled={this.reviewing || Number(token.ownerUserId) === actorId}
                    onclick={() => this.reviewMove(request, 'approve')}>Подтвердить</button>
                  <button type="button" className="Button Button--small" disabled={this.reviewing}
                    onclick={() => this.reviewMove(request, 'reject')}>Отклонить</button>
                </div>
              </li>
            ))}
          </ul>}
          {this.reviewError && <p className="ChakMaps-error" role="alert">{this.reviewError}</p>}
        </section>}
        {this.moveRequests.flatMap(request => {
          const token = this.map.tokens.find(item => Number(item.id) === request.tokenId);
          // A reviewer can also own a token. Mithril cannot mix keyed rows and nulls.
          if (!token || Number(token.ownerUserId) !== actorId) return [];
          const message = request.status === 'pending' ? 'Ход ждёт подтверждения' : feedback[request.status];
          return [<p key={request.id} className="ChakMaps-muted" role="status">{token.name} · {message}</p>];
        })}
      </>
    );
  }

  view() {
    const map = this.map;
    const pending = map?.requiresMoveApproval ? this.moveRequests.flatMap(request => {
      if (request.status !== 'pending') return [];
      const token = map.tokens.find(item => Number(item.id) === request.tokenId);
      return token ? [{ request, token }] : [];
    }) : [];
    const preview = pending.find(item => item.request.id === this.previewRequestId) ?? pending[0];
    return (
      <section className={'ChakMapEmbed' + (this.collapsed ? ' ChakMapEmbed--collapsed' : '')} aria-label="Интерактивная карта">
        <div className="ChakMapEmbed-heading">
          <strong>{map?.title || 'Игровая карта'}</strong>
          <button type="button" className="Button Button--link Button--small"
            aria-expanded={String(!this.collapsed)} aria-controls={this.bodyId}
            onclick={() => this.toggleCollapsed()}>{this.collapsed ? 'Показать карту' : 'Свернуть карту'}</button>
        </div>
        <div id={this.bodyId} hidden={this.collapsed}>
        {!this.collapsed && <>
        {this.refreshOnOpen && !this.loading && <p className="ChakMaps-muted" role="status">Дожидаемся сохранения фишки…</p>}
        {!this.requested && <p className="ChakMaps-muted">Игровая карта загрузится при прокрутке сюда.</p>}
        {this.loading && <p className="ChakMaps-muted">Загружаем игровую карту…</p>}
        {!this.loading && this.unavailable && (
          <p className="ChakMaps-muted">Карта в этом сообщении сейчас недоступна.</p>
        )}
        {!this.loading && map && (
          <>
            <button type="button" className="Button Button--link Button--small"
              onclick={() => this.load()}>Обновить карту</button>
            <MapSessionControls postId={this.postId} session={this.session} invalidate={() => this.requestRedraw()}
              onSaved={(session) => {
                this.session = session;
                this.syncEpoch++;
                if (session.paused) this.moveRequests = this.moveRequests.filter(item => item.status !== 'pending');
                postMapSync().wake();
              }} />
            <MapBoard map={map}
              movePreview={preview}
              metrics={gridMetrics(map.gridSize, map.gridOffsetX, map.gridOffsetY, this.imageDimensions)}
              mapTools={this.imageStatus === 'ready'}
              onSaveSpell={app.forum.attribute('canManageChakMaps') === true && this.serverCanManage
                ? layer => this.saveSpell(layer) : null}
              invalidateParent={() => this.attrs.invalidateParent?.()}
              canMoveToken={(token) => this.canMoveToken(token)}
              onTokenPointerDown={(event, token) => this.beginDrag(event, token)} />
            {this.syncError && <p className="ChakMaps-muted" role="status">{this.syncError}</p>}
            {this.moveError && <p className="ChakMaps-error">{this.moveError}</p>}
            {(!this.session.paused || this.canManageTokens()) && <p className="ChakMaps-muted">{map.requiresMoveApproval && !this.canManageTokens()
              ? 'Перетащите свою фишку, чтобы отправить ход на подтверждение.'
              : this.canManageTokens() ? 'Перетаскивайте фишки, чтобы изменить их положение.'
                : 'Перетаскивайте свою фишку. Для остальных фишек доступен только просмотр.'}</p>}
            {map.requiresMoveApproval && this.movePanel(pending, preview)}
          </>
        )}
        </>}
        </div>
      </section>
    );
  }
}
