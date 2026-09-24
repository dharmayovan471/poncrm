import { Component, Input, OnChanges, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { CONTACT_ROLES, type ContactRole } from '@pon/shared';

import { extractApiError } from '../../../../core/api/api-error.util';
import { ToastService } from '../../../../core/notifications/toast.service';
import { confirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Contact } from '../../../crm/models/customer.models';
import { ContactService } from '../../../crm/services/customer.service';
import { AutoCapitalizeDirective } from '../../../../shared/directives/auto-capitalize.directive';

/** Commercial / Technical Contact sections on a Lead — the same shape as Customer Detail's, before any customer account exists. */
@Component({
  selector: 'app-contacts-tab',
  imports: [FormsModule, MatButtonModule, MatIconModule, AutoCapitalizeDirective],
  templateUrl: './contacts-tab.component.html',
})
export class ContactsTabComponent implements OnChanges {
  @Input() leadId = '';
  /** Pass exactly one of `leadId` / `opportunityId` — this tab serves both. */
  @Input() opportunityId = '';

  private readonly contactService = inject(ContactService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);

  protected readonly contactRoles = CONTACT_ROLES;
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly contacts = signal<Contact[]>([]);

  protected readonly commercialContacts = computed(() => this.contacts().filter((c) => c.contactRole === 'COMMERCIAL'));
  protected readonly technicalContacts = computed(() => this.contacts().filter((c) => c.contactRole === 'TECHNICAL'));
  protected readonly generalContacts = computed(() => this.contacts().filter((c) => c.contactRole === 'GENERAL'));

  protected readonly addingContact = signal(false);
  protected readonly editingContactId = signal<string | null>(null);
  protected readonly contactName = signal('');
  protected readonly designation = signal('');
  protected readonly contactEmail = signal('');
  protected readonly contactMobile = signal('');
  protected readonly contactWhatsapp = signal('');
  protected readonly contactRole = signal<ContactRole>('GENERAL');

  ngOnChanges(): void {
    if (this.leadId || this.opportunityId) this.load();
  }

  private load(): void {
    this.loading.set(true);
    const parent = this.leadId ? { leadId: this.leadId } : { opportunityId: this.opportunityId };
    this.contactService.list({ ...parent, pageSize: 100 }).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.success) this.contacts.set(res.data.items);
      },
      error: () => this.loading.set(false),
    });
  }

  protected startAddContact(role: ContactRole): void {
    this.addingContact.set(true);
    this.editingContactId.set(null);
    this.contactName.set('');
    this.designation.set('');
    this.contactEmail.set('');
    this.contactMobile.set('');
    this.contactWhatsapp.set('');
    this.contactRole.set(role);
  }

  protected startEditContact(contact: Contact): void {
    this.addingContact.set(true);
    this.editingContactId.set(contact.id);
    this.contactName.set(contact.contactName);
    this.designation.set(contact.designation ?? '');
    this.contactEmail.set(contact.email ?? '');
    this.contactMobile.set(contact.mobile ?? '');
    this.contactWhatsapp.set(contact.whatsappNumber ?? '');
    this.contactRole.set(contact.contactRole);
  }

  protected saveContact(): void {
    const name = this.contactName().trim();
    if (!name) {
      this.toast.error('A contact needs a name.');
      return;
    }
    const payload = {
      contactName: name,
      designation: this.designation().trim() || undefined,
      email: this.contactEmail().trim() || undefined,
      mobile: this.contactMobile().trim() || undefined,
      whatsappNumber: this.contactWhatsapp().trim() || undefined,
      contactRole: this.contactRole(),
    };

    const editingId = this.editingContactId();
    this.busy.set(true);
    const request = editingId
      ? this.contactService.update(editingId, payload)
      : this.contactService.create({
          ...payload,
          ...(this.leadId ? { leadId: this.leadId } : { opportunityId: this.opportunityId }),
          isPrimary: false,
          isActive: true,
        });

    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Contact updated.' : `${res.data.contactName} added.`);
          this.addingContact.set(false);
          this.load();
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

  protected makePrimary(contact: Contact): void {
    this.contactService.update(contact.id, { isPrimary: true }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success(`${contact.contactName} is now the primary contact.`); this.load(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeContact(contact: Contact): void {
    confirmDialog(this.dialog, {
      title: 'Delete contact',
      message: contact.isPrimary ? `Delete ${contact.contactName}? Another contact will be promoted to primary.` : `Delete ${contact.contactName}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.contactService.delete(contact.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Contact deleted.'); this.load(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
