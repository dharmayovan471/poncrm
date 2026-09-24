import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { BIN_STATUSES, BIN_TYPES, ZONE_TYPES, type BinStatus, type BinType, type ZoneType } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Warehouse } from '../../purchase/models/purchase.models';
import { WarehouseService } from '../../purchase/services/purchase.service';
import type { BinListRow, LocationTree, LocationTreeRack, LocationTreeShelf, LocationTreeZone } from '../models/location.models';
import { LocationService } from '../services/location.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const BIN_STATUS_CLASS: Record<string, string> = {
  AVAILABLE: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  BLOCKED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  RESERVED: 'bg-amber-50 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  INACTIVE: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

@Component({
  selector: 'app-locations',
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './locations.component.html',
})
export class LocationsComponent {
  private readonly locationService = inject(LocationService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly binStatuses = BIN_STATUSES;
  protected readonly binTypes = BIN_TYPES;
  protected readonly zoneTypes = ZONE_TYPES;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly warehouses = signal<Warehouse[]>([]);
  protected readonly warehouseId = signal('');
  protected readonly tree = signal<LocationTree | null>(null);

  /** Racks expanded in the tree, and the rack whose bins are on show. */
  protected readonly expandedZones = signal<Set<string>>(new Set());
  protected readonly selectedRack = signal<LocationTreeRack | null>(null);
  protected readonly bins = signal<BinListRow[]>([]);
  protected readonly binsLoading = signal(false);

  // Inline creation forms — a tree editor reads better than three dialogs.
  protected readonly addingZone = signal(false);
  protected readonly newZoneCode = signal('');
  protected readonly newZoneName = signal('');
  protected readonly newZoneType = signal<ZoneType>('STORAGE');

  protected readonly addingRackIn = signal<string | null>(null);
  protected readonly newRackCode = signal('');
  protected readonly newRackName = signal('');

  protected readonly generating = signal(false);
  protected readonly genRows = signal(4);
  protected readonly genColumns = signal(5);
  protected readonly genPrefix = signal('B');
  protected readonly genType = signal<BinType>('STORAGE');
  protected readonly genShelfId = signal('');

  protected readonly addingShelfIn = signal<string | null>(null);
  protected readonly newShelfCode = signal('');
  protected readonly newShelfName = signal('');

  protected readonly totalBins = computed(() =>
    (this.tree()?.zones ?? []).reduce(
      (sum, zone) => sum + zone.racks.reduce((rackSum, rack) => rackSum + rack.binCount, 0),
      0,
    ),
  );
  protected readonly totalRacks = computed(() =>
    (this.tree()?.zones ?? []).reduce((sum, zone) => sum + zone.racks.length, 0),
  );

  constructor() {
    this.warehouseService.list({ pageSize: 100, isActive: true }).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.warehouses.set(res.data.items);
        const first = res.data.items[0];
        if (first) {
          this.warehouseId.set(first.id);
          this.loadTree();
        } else {
          this.state.set('ready');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  protected binStatusClass(status: string): string {
    return BIN_STATUS_CLASS[status] ?? BIN_STATUS_CLASS['INACTIVE']!;
  }

  protected label(value: string): string {
    return value.replace(/_/g, ' ');
  }

  protected isExpanded(zoneId: string): boolean {
    return this.expandedZones().has(zoneId);
  }

  protected toggleZone(zoneId: string): void {
    this.expandedZones.update((current) => {
      const next = new Set(current);
      if (next.has(zoneId)) next.delete(zoneId);
      else next.add(zoneId);
      return next;
    });
  }

  protected onWarehouseChange(id: string): void {
    this.warehouseId.set(id);
    this.selectedRack.set(null);
    this.bins.set([]);
    this.expandedZones.set(new Set());
    this.loadTree();
  }

  protected loadTree(): void {
    const id = this.warehouseId();
    if (!id) return;
    this.state.set('loading');
    this.locationService.tree(id).subscribe({
      next: (res) => {
        if (!res.success) {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
          return;
        }
        this.tree.set(res.data);
        // Keep every zone open — the tree is small and hiding it costs a click
        // for no benefit.
        this.expandedZones.set(new Set(res.data.zones.map((zone) => zone.id)));
        this.state.set('ready');
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  /* ---------------- Zones ---------------- */

  protected startAddZone(): void {
    this.addingZone.set(true);
    this.newZoneCode.set('');
    this.newZoneName.set('');
    this.newZoneType.set('STORAGE');
  }

  protected saveZone(): void {
    const code = this.newZoneCode().trim();
    const name = this.newZoneName().trim();
    if (!code || !name) {
      this.toast.error('A zone needs both a code and a name.');
      return;
    }
    this.busy.set(true);
    this.locationService
      .createZone({ warehouseId: this.warehouseId(), code, name, zoneType: this.newZoneType(), isActive: true })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(`Zone ${res.data.code} created.`);
            this.addingZone.set(false);
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected removeZone(zone: LocationTreeZone): void {
    confirmDialog(this.dialog, {
      title: 'Delete zone',
      message: `Delete zone ${zone.code} — ${zone.name}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.locationService.deleteZone(zone.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Zone deleted.');
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Racks ---------------- */

  protected startAddRack(zoneId: string): void {
    this.addingRackIn.set(zoneId);
    this.newRackCode.set('');
    this.newRackName.set('');
  }

  protected saveRack(): void {
    const zoneId = this.addingRackIn();
    const code = this.newRackCode().trim();
    const name = this.newRackName().trim();
    if (!zoneId) return;
    if (!code || !name) {
      this.toast.error('A rack needs both a code and a name.');
      return;
    }
    this.busy.set(true);
    this.locationService.createRack({ zoneId, code, name, isActive: true }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(`Rack ${res.data.code} created.`);
          this.addingRackIn.set(null);
          this.loadTree();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected removeRack(rack: LocationTreeRack): void {
    confirmDialog(this.dialog, {
      title: 'Delete rack',
      message: `Delete rack ${rack.code} — ${rack.name}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.locationService.deleteRack(rack.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Rack deleted.');
            if (this.selectedRack()?.id === rack.id) {
              this.selectedRack.set(null);
              this.bins.set([]);
            }
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Shelves (optional level between Rack and Bin) ---------------- */

  protected startAddShelf(rackId: string): void {
    this.addingShelfIn.set(rackId);
    this.newShelfCode.set('');
    this.newShelfName.set('');
  }

  protected saveShelf(): void {
    const rackId = this.addingShelfIn();
    const code = this.newShelfCode().trim();
    const name = this.newShelfName().trim();
    if (!rackId) return;
    if (!code || !name) {
      this.toast.error('A shelf needs both a code and a name.');
      return;
    }
    this.busy.set(true);
    this.locationService.createShelf({ rackId, code, name, isActive: true }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(`Shelf ${res.data.code} created.`);
          this.addingShelfIn.set(null);
          this.loadTree();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected removeShelf(shelf: LocationTreeShelf): void {
    confirmDialog(this.dialog, {
      title: 'Delete shelf',
      message: `Delete shelf ${shelf.code} — ${shelf.name}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.locationService.deleteShelf(shelf.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Shelf deleted.');
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Bins ---------------- */

  protected selectRack(rack: LocationTreeRack): void {
    this.selectedRack.set(rack);
    this.generating.set(false);
    this.loadBins();
  }

  private loadBins(): void {
    const rack = this.selectedRack();
    if (!rack) return;
    this.binsLoading.set(true);
    this.locationService.listBins({ rackId: rack.id, pageSize: 100, sortBy: 'code', sortDir: 'asc' }).subscribe({
      next: (res) => {
        this.binsLoading.set(false);
        if (res.success) this.bins.set(res.data.items);
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => {
        this.binsLoading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected startGenerate(): void {
    const rack = this.selectedRack();
    this.generating.set(true);
    this.genRows.set(rack?.rows ?? 4);
    this.genColumns.set(rack?.columns ?? 5);
    this.genShelfId.set('');
  }

  protected generate(): void {
    const rack = this.selectedRack();
    if (!rack) return;
    this.busy.set(true);
    this.locationService
      .generateBins({
        rackId: rack.id,
        shelfId: this.genShelfId() || undefined,
        rows: Number(this.genRows()),
        columns: Number(this.genColumns()),
        prefix: this.genPrefix().trim(),
        binType: this.genType(),
      })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          if (res.success) {
            this.toast.success(
              res.data.skipped > 0
                ? `${res.data.created} bin(s) created, ${res.data.skipped} already existed.`
                : `${res.data.created} bin(s) created.`,
            );
            this.generating.set(false);
            this.loadBins();
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => {
          this.busy.set(false);
          this.toast.error(extractApiError(err).message);
        },
      });
  }

  protected setBinStatus(bin: BinListRow, status: string): void {
    this.locationService.updateBin(bin.id, { status: status as BinStatus }).subscribe({
      next: (res) => {
        if (res.success) {
          this.bins.update((current) => current.map((row) => (row.id === bin.id ? { ...row, status: res.data.status } : row)));
          this.loadTree();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeBin(bin: BinListRow): void {
    confirmDialog(this.dialog, {
      title: 'Delete bin',
      message: `Delete bin ${bin.locationCode}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.locationService.deleteBin(bin.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Bin deleted.');
            this.loadBins();
            this.loadTree();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
