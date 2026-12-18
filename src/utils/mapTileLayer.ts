import L from 'leaflet';

export class OfflineGridTileLayer extends L.GridLayer {
  private readonly bgHex: string;

  constructor(bgHex = '#0b1f3a', options?: L.GridLayerOptions) {
    super(options);
    this.bgHex = bgHex;
  }

  createTile(coords: L.Coords): HTMLElement {
    const tile = document.createElement('canvas');
    const size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;
    const ctx = tile.getContext('2d');
    if (ctx) {
      ctx.fillStyle = this.bgHex;
      ctx.fillRect(0, 0, size.x, size.y);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0, 0, size.x, size.y);

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.beginPath();
      ctx.moveTo(size.x / 2, 0);
      ctx.lineTo(size.x / 2, size.y);
      ctx.moveTo(0, size.y / 2);
      ctx.lineTo(size.x, size.y / 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(186, 230, 253, 0.58)';
      ctx.font = '10px monospace';
      ctx.fillText(`Grid ${coords.z}/${coords.x}/${coords.y}`, 8, 18);
    }
    return tile;
  }
}
