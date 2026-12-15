import MapImageModal from '../components/MapImageModal';
import Button from 'flarum/common/components/Button';
import Page from 'flarum/common/components/Page';
import Link from 'flarum/common/components/Link';
import { endpoint, displayError } from '../api';
import { canManageResponse, normalizeMap, normalizeMapList, resourceBody } from '../apiResponse.mjs';

export default class MapListPage extends Page {
  oninit(vnode) {
    super.oninit(vnode);
    this.maps = [];
    this.canManage = false;
    this.loading = true;
    this.error = '';
    this.deletingIds = new Set();
    this.staffAllowed = app.forum.attribute('canManageChakMaps') === true;
    if (this.staffAllowed) this.load();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    app.setTitle('Карты');
  }

  async load() {
    try {
      const result = await app.request({ method: 'GET', url: endpoint('chak-maps') });
      // The API returns newest first. End the catalog with the newest card and its create shortcut.
      this.maps = normalizeMapList(result).reverse();
      this.canManage = canManageResponse(result);
    } catch (error) {
      this.error = displayError(error);
    } finally {
      this.loading = false;
      m.redraw();
    }
  }

  openCreate() {
    if (!this.canManage || app.modal.isModalOpen()) return;
    app.modal.show(MapImageModal, {
      mode: 'map',
      onSave: data => this.create(data),
      onSaved: id => m.route.set(app.route('chak.map', { id })),
    });
  }

  async create({ name: title, imageUrl: backgroundUrl, file }) {
    if (!this.canManage) throw new Error('Нет прав на создание карты.');
    let body;
    if (file) {
      body = new FormData();
      body.append('title', title);
      body.append('image', file);
    } else {
      body = resourceBody('chak-maps', { title, backgroundUrl });
    }
    const result = await app.request({
      method: 'POST', url: endpoint('chak-maps'), body,
      ...(file ? { serialize: value => value } : {}),
      errorHandler: () => {},
    });
    return normalizeMap(result.data).id;
  }

  async deleteMap(map) {
    if (!this.canManage || this.deletingIds.has(map.id)) return;
    const confirmed = window.confirm(
      `Удалить карту «${map.title}» (#${map.id}) вместе со ВСЕМИ фишками?\n\nЭто действие необратимо.`
    );
    if (!confirmed) return;

    this.deletingIds.add(map.id);
    this.error = '';
    m.redraw();
    try {
      await app.request({
        method: 'DELETE',
        url: endpoint(`chak-maps/${map.id}`),
      });
      this.maps = this.maps.filter((entry) => entry.id !== map.id);
    } catch (error) {
      this.error = `Не удалось удалить карту #${map.id}: ${displayError(error)}`;
    } finally {
      this.deletingIds.delete(map.id);
      m.redraw();
    }
  }

  card(map, isNewest) {
    const deleting = this.deletingIds.has(map.id);
    return <li className="ChakMaps-cardRow" key={map.id}>
      <div className="ChakMaps-cardFrame">
        <Link className="ChakMaps-card" href={app.route('chak.map', { id: map.id })}>
          <img className="ChakMaps-cardThumb" src={map.backgroundUrl} loading="lazy" decoding="async" alt="" />
          <span className="ChakMaps-cardInfo">
            <strong>{map.title}</strong>
            <span className="ChakMaps-muted">Карта #{map.id} · сетка {map.gridSize} px</span>
          </span>
        </Link>
        {this.canManage && <Button className="Button Button--icon ChakMaps-deleteButton" icon="fas fa-trash-alt"
          aria-label={`Удалить карту «${map.title}» (#${map.id})`} title={`Удалить карту #${map.id} и все её фишки`}
          loading={deleting} disabled={deleting} onclick={() => this.deleteMap(map)} />}
      </div>
      {this.canManage && isNewest && <button className="ChakMaps-addButton" type="button" aria-haspopup="dialog"
        aria-label="Создать новую карту" title="Создать карту" onclick={() => this.openCreate()}>
        <span aria-hidden="true">+</span>
      </button>}
    </li>;
  }

  view() {
    if (!this.staffAllowed) {
      return <div className="container ChakMaps-page">
        <p className="ChakMaps-error">Каталог карт доступен только администрации и назначенным мастерам.</p>
        <p><Link href="/">← На форум</Link></p>
      </div>;
    }

    return (
      <div className="container ChakMaps-page">
        <div className="ChakMaps-heading">
          <h1>🗺 Игровые карты</h1>
          {this.canManage && <Button className="Button Button--primary"
            aria-haspopup="dialog" onclick={() => this.openCreate()}>Создать карту</Button>}
        </div>
        {this.error && <p className="ChakMaps-error" role="alert">{this.error}</p>}
        {this.loading ? <p>Загрузка…</p> : this.maps.length
          ? <ul className="ChakMaps-list">{this.maps.map((map, index) => this.card(map, index === this.maps.length - 1))}</ul>
          : !this.error && <p className="ChakMaps-empty">Пока нет ни одной карты.</p>}
      </div>
    );
  }
}
