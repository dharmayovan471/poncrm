import { Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { extractApiError } from '../../../core/api/api-error.util';
import { ToastService } from '../../../core/notifications/toast.service';
import type { AttachmentParent } from '../../../features/crm/services/attachment.service';
import { AttachmentService } from '../../../features/crm/services/attachment.service';
import type { Attachment, FileConfig } from '../../../features/crm/models/product-requirement.models';

const DEFAULT_CONFIG: FileConfig = {
  allowMultiple: true,
  maxSizeMb: 10,
  allowedExtensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'dwg'],
};

/**
 * Self-contained upload widget: given a parent (lead/opportunity/product
 * requirement/question answer), it lists, uploads, previews and deletes that
 * parent's attachments directly through `AttachmentService`. Reused for
 * Common Attachments, Product Attachments, and FILE_UPLOAD question answers
 * — the only thing that changes between those is the `parent` input.
 */
@Component({
  selector: 'app-file-upload',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './file-upload.component.html',
})
export class FileUploadComponent implements OnChanges {
  @Input({ required: true }) parent!: AttachmentParent;
  @Input() fileConfig: FileConfig | null = null;
  @Input() canManage = true;
  @Output() changed = new EventEmitter<void>();

  private readonly attachmentService = inject(AttachmentService);
  private readonly toast = inject(ToastService);

  protected readonly files = signal<Attachment[]>([]);
  protected readonly loading = signal(false);
  protected readonly uploading = signal(false);

  protected get config(): FileConfig {
    return this.fileConfig ?? DEFAULT_CONFIG;
  }

  ngOnChanges(): void {
    if (this.parent) this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.attachmentService.list(this.parent).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.files.set(res.data);
      },
      error: () => this.loading.set(false),
    });
  }

  protected isImage(file: Attachment): boolean {
    return !!file.mimeType?.startsWith('image/');
  }

  protected extensionOf(fileName: string): string {
    return (fileName.split('.').pop() ?? '').toLowerCase();
  }

  protected formatSize(bytes: number | null): string {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  protected downloadUrl(file: Attachment): string {
    return this.attachmentService.downloadUrl(file.id);
  }

  protected onFilesPicked(input: HTMLInputElement): void {
    const picked = input.files;
    if (!picked || picked.length === 0) return;

    const files = this.config.allowMultiple ? Array.from(picked) : [picked[0]!];
    // Single-file questions/slots: picking a new file replaces whatever's there.
    if (!this.config.allowMultiple && this.files().length > 0) {
      for (const existing of this.files()) this.attachmentService.delete(existing.id).subscribe();
    }
    for (const file of files) {
      const ext = this.extensionOf(file.name);
      if (this.config.allowedExtensions.length > 0 && !this.config.allowedExtensions.includes(ext)) {
        this.toast.error(`"${file.name}" is a .${ext} file — allowed types are ${this.config.allowedExtensions.join(', ')}.`);
        continue;
      }
      if (file.size > this.config.maxSizeMb * 1024 * 1024) {
        this.toast.error(`"${file.name}" is larger than the ${this.config.maxSizeMb} MB limit.`);
        continue;
      }
      this.upload(file);
    }
    input.value = '';
  }

  private upload(file: File): void {
    this.uploading.set(true);
    this.attachmentService.upload(this.parent, file).subscribe({
      next: (res) => {
        this.uploading.set(false);
        if (res.success) {
          this.toast.success(`${file.name} uploaded.`);
          this.load();
          this.changed.emit();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => {
        this.uploading.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  protected remove(file: Attachment): void {
    this.attachmentService.delete(file.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`${file.fileName} removed.`);
          this.load();
          this.changed.emit();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }
}
