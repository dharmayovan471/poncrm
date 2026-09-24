import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTabsModule } from '@angular/material/tabs';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BANK_ACCOUNT_TYPES, CONTACT_ROLES, PERMISSIONS, type BankAccountType, type ContactRole, type PermissionCode } from '@pon/shared';

import { extractApiError } from '../../../core/api/api-error.util';
import { PermissionService } from '../../../core/auth/permission.service';
import { GeoService, type Country, type District, type State } from '../../../core/api/geo.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { BreadcrumbComponent } from '../../../shared/components/breadcrumb/breadcrumb.component';
import { confirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import type { Lead } from '../../leads/models/lead.models';
import { LeadService } from '../../leads/services/lead.service';
import type { Opportunity } from '../models/opportunity.models';
import { OpportunityService } from '../services/opportunity.service';
import type { BankDetail, Contact, CustomerDetail, CustomerDivisionSummary } from '../models/customer.models';
import { BankDetailService, ContactService, CustomerDivisionService, CustomerService } from '../services/customer.service';
import { AutoCapitalizeDirective } from '../../../shared/directives/auto-capitalize.directive';

type LoadState = 'loading' | 'ready' | 'error';

const STATUS_CLASS: Record<string, string> = {
  ACTIVE: 'bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  INACTIVE: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
  BLOCKED: 'bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-300',
};

@Component({
  selector: 'app-customer-detail',
  imports: [DatePipe, FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTabsModule, MatTooltipModule, NgTemplateOutlet, RouterLink, BreadcrumbComponent, AutoCapitalizeDirective],
  templateUrl: './customer-detail.component.html',
})
export class CustomerDetailComponent {
  private readonly customerService = inject(CustomerService);
  private readonly contactService = inject(ContactService);
  private readonly bankDetailService = inject(BankDetailService);
  private readonly divisionService = inject(CustomerDivisionService);
  private readonly geoService = inject(GeoService);
  private readonly leadService = inject(LeadService);
  private readonly opportunityService = inject(OpportunityService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);

  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  protected readonly contactRoles = CONTACT_ROLES;
  protected readonly bankAccountTypes = BANK_ACCOUNT_TYPES;

  protected readonly state = signal<LoadState>('loading');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly customer = signal<CustomerDetail | null>(null);

  // Inline contact form — a drawer for four fields is more ceremony than help.
  protected readonly addingContact = signal(false);
  protected readonly editingContactId = signal<string | null>(null);
  protected readonly contactName = signal('');
  protected readonly designation = signal('');
  protected readonly contactEmail = signal('');
  protected readonly contactMobile = signal('');
  protected readonly contactWhatsapp = signal('');
  protected readonly contactRole = signal<ContactRole>('GENERAL');

  protected readonly primaryContact = computed(() => this.customer()?.contacts.find((c) => c.isPrimary) ?? null);
  protected readonly commercialContacts = computed(() => this.customer()?.contacts.filter((c) => c.contactRole === 'COMMERCIAL') ?? []);
  protected readonly technicalContacts = computed(() => this.customer()?.contacts.filter((c) => c.contactRole === 'TECHNICAL') ?? []);
  protected readonly generalContacts = computed(() => this.customer()?.contacts.filter((c) => c.contactRole === 'GENERAL') ?? []);

  protected readonly bankDetails = signal<BankDetail[]>([]);
  protected readonly addingBank = signal(false);
  protected readonly editingBankId = signal<string | null>(null);
  protected bankName = '';
  protected bankBranch = '';
  protected bankAccountName = '';
  protected bankAccountNumber = '';
  protected bankIfsc = '';
  protected bankAccountType: BankAccountType = 'CURRENT';

  // ---------------- Divisions tab ----------------
  protected readonly divisions = signal<CustomerDivisionSummary[]>([]);
  protected readonly divisionsLoaded = signal(false);
  protected readonly addingDivision = signal(false);
  protected readonly editingDivisionId = signal<string | null>(null);
  protected divisionCode = '';
  protected divisionName = '';
  protected divisionType = '';
  protected divisionState = '';
  protected divisionContactNumber = '';
  protected divisionEmail = '';
  protected divisionAddressLine1 = '';
  protected divisionCity = '';
  protected divisionPostalCode = '';
  protected divisionCountryId = '';
  protected divisionStateId = '';
  protected divisionDistrictId = '';
  protected divisionLatitude: number | null = null;
  protected divisionLongitude: number | null = null;

  protected readonly divisionCountries = signal<Country[]>([]);
  protected readonly divisionStates = signal<State[]>([]);
  protected readonly divisionDistricts = signal<District[]>([]);

  /** The division currently expanded to show its own Commercial/Technical contacts (item 8) — one at a time. */
  protected readonly expandedDivisionId = signal<string | null>(null);
  protected readonly divisionContacts = signal<Contact[]>([]);
  protected readonly addingDivisionContact = signal(false);
  /** Set while an existing division contact is being edited in place; null means the form is adding a new one. */
  protected readonly editingDivisionContactId = signal<string | null>(null);
  protected divisionContactName = '';
  protected divisionContactDesignation = '';
  protected divisionContactRole: ContactRole = 'COMMERCIAL';
  protected divisionContactEmail = '';
  protected divisionContactMobile = '';

  protected readonly divisionCommercialContacts = computed(() => this.divisionContacts().filter((c) => c.contactRole === 'COMMERCIAL'));
  protected readonly divisionTechnicalContacts = computed(() => this.divisionContacts().filter((c) => c.contactRole === 'TECHNICAL'));
  /** Everything that is neither Commercial nor Technical — without this group those contacts would be saved but rendered nowhere. */
  protected readonly divisionOtherContacts = computed(() =>
    this.divisionContacts().filter((c) => c.contactRole !== 'COMMERCIAL' && c.contactRole !== 'TECHNICAL'),
  );

  // ---------------- Leads / Opportunities tabs (lazy-loaded on first visit) ----------------
  protected readonly leads = signal<Lead[]>([]);
  protected readonly leadsLoaded = signal(false);
  protected readonly opportunities = signal<Opportunity[]>([]);
  protected readonly opportunitiesLoaded = signal(false);

  protected can(code: PermissionCode): boolean {
    return this.permissions.has(code);
  }

  /** Address parts joined, skipping the blanks. Templates cannot call globals. */
  protected readonly formattedAddress = computed(() => {
    const c = this.customer();
    if (!c) return '—';
    const parts = [c.addressLine1, c.addressLine2, c.district, c.city, c.state, c.postalCode, c.country].filter(
      (part): part is string => !!part && part.trim().length > 0,
    );
    return parts.length > 0 ? parts.join(', ') : '—';
  });

  protected readonly formattedFactoryAddress = computed(() => {
    const c = this.customer();
    if (!c) return '—';
    const parts = [c.factoryAddressLine1, c.factoryAddressLine2, c.factoryDistrict, c.factoryCity, c.factoryPostalCode].filter(
      (part): part is string => !!part && part.trim().length > 0,
    );
    return parts.length > 0 ? parts.join(', ') : '—';
  });

  /** A plain deep link — no Google Maps API key needed for this, unlike the picker. */
  protected mapsUrl(block: 'contact' | 'factory'): string | null {
    const c = this.customer();
    if (!c) return null;
    const lat = block === 'contact' ? c.latitude : c.factoryLatitude;
    const lng = block === 'contact' ? c.longitude : c.factoryLongitude;
    if (lat && lng) return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

    const address = block === 'contact' ? this.formattedAddress() : this.formattedFactoryAddress();
    return address && address !== '—' ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;
  }

  constructor() {
    this.load();
    this.geoService.countries({ pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.divisionCountries.set(res.data); },
      error: () => undefined,
    });
  }

  /** Cascading: picking a country loads its states and clears whatever state/district was previously chosen. */
  protected onDivisionCountryChanged(): void {
    this.divisionStateId = '';
    this.divisionDistrictId = '';
    this.divisionDistricts.set([]);
    if (!this.divisionCountryId) {
      this.divisionStates.set([]);
      return;
    }
    this.geoService.states({ countryId: this.divisionCountryId, pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.divisionStates.set(res.data); },
      error: () => undefined,
    });
  }

  /** Cascading: picking a state loads its districts, clears whatever district was previously chosen, and keeps the free-text State column (used by the Divisions table) in sync. */
  protected onDivisionStateChanged(): void {
    this.divisionDistrictId = '';
    this.divisionState = this.divisionStates().find((s) => s.id === this.divisionStateId)?.name ?? '';
    if (!this.divisionStateId) {
      this.divisionDistricts.set([]);
      return;
    }
    this.geoService.districts({ stateId: this.divisionStateId, isActive: true, pageSize: 300 }).subscribe({
      next: (res) => { if (res.success) this.divisionDistricts.set(res.data); },
      error: () => undefined,
    });
  }

  /** No Google Maps API key is configured — this is a plain deep link, not an API call. */
  protected divisionMapsUrl(): string | null {
    if (this.divisionLatitude && this.divisionLongitude) {
      return `https://www.google.com/maps/search/?api=1&query=${this.divisionLatitude},${this.divisionLongitude}`;
    }
    const stateName = this.divisionStates().find((s) => s.id === this.divisionStateId)?.name;
    const countryName = this.divisionCountries().find((c) => c.id === this.divisionCountryId)?.name;
    const parts = [this.divisionAddressLine1, this.divisionCity, stateName, countryName].filter((p) => !!p && p.trim().length > 0);
    return parts.length > 0 ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}` : null;
  }

  protected statusClass(status: string): string {
    return STATUS_CLASS[status] ?? STATUS_CLASS['INACTIVE']!;
  }

  protected back(): void {
    void this.router.navigate(['/crm/customers']);
  }

  protected edit(): void {
    void this.router.navigate(['/crm/customers', this.id, 'edit']);
  }

  private load(): void {
    this.state.set('loading');
    this.customerService.get(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.customer.set(res.data);
          this.state.set('ready');
          if (this.can(PERMISSIONS.CUSTOMER_BANK_VIEW)) this.loadBankDetails();
        } else {
          this.errorMessage.set(res.error.message);
          this.state.set('error');
        }
      },
      error: (err: unknown) => {
        this.errorMessage.set(extractApiError(err).message);
        this.state.set('error');
      },
    });
  }

  private loadBankDetails(): void {
    this.bankDetailService.list(this.id).subscribe({
      next: (res) => { if (res.success) this.bankDetails.set(res.data); },
      error: () => undefined,
    });
  }

  /** Tabs fetch their own data once, the first time they're actually opened — no point loading Leads/Opportunities for a customer nobody drills into. */
  protected onTabChange(index: number): void {
    if (index === 1 && !this.divisionsLoaded()) this.loadDivisions();
    if (index === 2 && !this.leadsLoaded()) this.loadLeads();
    if (index === 3 && !this.opportunitiesLoaded()) this.loadOpportunities();
  }

  private loadDivisions(): void {
    this.divisionService.summaryForCustomer(this.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.divisions.set(res.data);
          this.divisionsLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  private loadLeads(): void {
    this.leadService.list({ customerId: this.id, pageSize: 100 }).subscribe({
      next: (res) => {
        if (res.success) {
          this.leads.set(res.data.items);
          this.leadsLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  private loadOpportunities(): void {
    this.opportunityService.list({ customerId: this.id, pageSize: 100 }).subscribe({
      next: (res) => {
        if (res.success) {
          this.opportunities.set(res.data.items);
          this.opportunitiesLoaded.set(true);
        }
      },
      error: () => undefined,
    });
  }

  /* ---------------- Divisions ---------------- */

  protected startAddDivision(): void {
    this.addingDivision.set(true);
    this.editingDivisionId.set(null);
    this.divisionCode = '';
    this.divisionName = '';
    this.divisionType = '';
    this.divisionState = '';
    this.divisionContactNumber = '';
    this.divisionEmail = '';
    this.divisionAddressLine1 = '';
    this.divisionCity = '';
    this.divisionPostalCode = '';
    this.divisionCountryId = '';
    this.divisionStateId = '';
    this.divisionDistrictId = '';
    this.divisionLatitude = null;
    this.divisionLongitude = null;
    this.divisionStates.set([]);
    this.divisionDistricts.set([]);
  }

  protected startEditDivision(division: CustomerDivisionSummary): void {
    this.addingDivision.set(true);
    this.editingDivisionId.set(division.id);
    this.divisionCode = division.divisionCode;
    this.divisionName = division.divisionName;
    this.divisionType = division.divisionType ?? '';
    this.divisionState = division.state ?? '';
    this.divisionContactNumber = division.contactNumber ?? '';
    this.divisionEmail = division.email ?? '';
    this.divisionAddressLine1 = division.addressLine1 ?? '';
    this.divisionCity = division.city ?? '';
    this.divisionPostalCode = division.postalCode ?? '';
    this.divisionCountryId = division.countryId ?? '';
    this.divisionStateId = division.stateId ?? '';
    this.divisionDistrictId = division.districtId ?? '';
    this.divisionLatitude = division.latitude === null ? null : Number(division.latitude);
    this.divisionLongitude = division.longitude === null ? null : Number(division.longitude);
    this.divisionStates.set([]);
    this.divisionDistricts.set([]);
    if (this.divisionCountryId) {
      this.geoService.states({ countryId: this.divisionCountryId, pageSize: 300 }).subscribe({
        next: (res) => { if (res.success) this.divisionStates.set(res.data); },
        error: () => undefined,
      });
    }
    if (this.divisionStateId) {
      this.geoService.districts({ stateId: this.divisionStateId, isActive: true, pageSize: 300 }).subscribe({
        next: (res) => { if (res.success) this.divisionDistricts.set(res.data); },
        error: () => undefined,
      });
    }
  }

  protected saveDivision(): void {
    if (!this.divisionCode.trim() || !this.divisionName.trim()) {
      this.toast.error('Division code and name are required.');
      return;
    }
    const payload = {
      divisionCode: this.divisionCode.trim(),
      divisionName: this.divisionName.trim(),
      divisionType: this.divisionType.trim() || undefined,
      state: this.divisionState.trim() || undefined,
      contactNumber: this.divisionContactNumber.trim() || undefined,
      email: this.divisionEmail.trim() || undefined,
      addressLine1: this.divisionAddressLine1.trim() || undefined,
      city: this.divisionCity.trim() || undefined,
      postalCode: this.divisionPostalCode.trim() || undefined,
      countryId: this.divisionCountryId || undefined,
      stateId: this.divisionStateId || undefined,
      districtId: this.divisionDistrictId || undefined,
      latitude: this.divisionLatitude ?? undefined,
      longitude: this.divisionLongitude ?? undefined,
    };
    const editingId = this.editingDivisionId();
    this.busy.set(true);
    const request = editingId ? this.divisionService.update(editingId, payload) : this.divisionService.create({ ...payload, customerId: this.id, isActive: true });

    request.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success(editingId ? 'Division updated.' : `${res.data.divisionName} added.`);
          this.addingDivision.set(false);
          this.loadDivisions();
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

  protected toggleDivisionActive(division: CustomerDivisionSummary): void {
    this.divisionService.update(division.id, { isActive: !division.isActive }).subscribe({
      next: (res) => (res.success ? this.loadDivisions() : this.toast.error(res.error.message)),
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeDivision(division: CustomerDivisionSummary): void {
    confirmDialog(this.dialog, {
      title: 'Delete division',
      message: `Delete ${division.divisionName} (${division.divisionCode})? This is blocked if any Lead or Opportunity references it.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.divisionService.delete(division.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Division deleted.');
            this.loadDivisions();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /** Expands a division to show its own Commercial/Technical contacts — collapses if the same one is clicked again. */
  protected toggleExpandDivision(division: CustomerDivisionSummary): void {
    if (this.expandedDivisionId() === division.id) {
      this.expandedDivisionId.set(null);
      this.divisionContacts.set([]);
      return;
    }
    this.expandedDivisionId.set(division.id);
    this.addingDivisionContact.set(false);
    this.refreshExpandedDivisionContacts();
  }

  /** Keeps the Divisions table's Contacts column truthful without re-fetching the whole summary. */
  private adjustDivisionContactCount(divisionId: string, delta: number): void {
    this.divisions.update((list) =>
      list.map((d) => (d.id === divisionId ? { ...d, contactCount: Math.max(0, d.contactCount + delta) } : d)),
    );
  }

  protected startAddDivisionContact(role: ContactRole): void {
    this.addingDivisionContact.set(true);
    this.editingDivisionContactId.set(null);
    this.divisionContactName = '';
    this.divisionContactDesignation = '';
    this.divisionContactRole = role;
    this.divisionContactEmail = '';
    this.divisionContactMobile = '';
  }

  /** Opens the same inline form against an existing contact — the role is editable, so a contact can be moved between groups. */
  protected startEditDivisionContact(contact: Contact): void {
    this.addingDivisionContact.set(true);
    this.editingDivisionContactId.set(contact.id);
    this.divisionContactName = contact.contactName;
    this.divisionContactDesignation = contact.designation ?? '';
    this.divisionContactRole = contact.contactRole;
    this.divisionContactEmail = contact.email ?? '';
    this.divisionContactMobile = contact.mobile ?? '';
  }

  protected cancelDivisionContactForm(): void {
    this.addingDivisionContact.set(false);
    this.editingDivisionContactId.set(null);
  }

  /** One form serves both adding and editing — `editingDivisionContactId` decides which. */
  protected saveDivisionContact(): void {
    const divisionId = this.expandedDivisionId();
    if (!divisionId) return;
    const name = this.divisionContactName.trim();
    if (!name) {
      this.toast.error('A contact needs a name.');
      return;
    }

    const fields = {
      contactName: name,
      designation: this.divisionContactDesignation.trim() || undefined,
      email: this.divisionContactEmail.trim() || undefined,
      mobile: this.divisionContactMobile.trim() || undefined,
      contactRole: this.divisionContactRole,
    };
    const editingId = this.editingDivisionContactId();

    this.busy.set(true);
    const request$ = editingId
      ? this.contactService.update(editingId, fields)
      : this.contactService.create({ ...fields, customerId: this.id, divisionId, isPrimary: false, isActive: true });

    request$.subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.success) {
          this.toast.error(res.error.message);
          return;
        }
        this.toast.success(editingId ? `${res.data.contactName} updated.` : `${res.data.contactName} added.`);
        this.cancelDivisionContactForm();
        if (editingId) {
          this.divisionContacts.update((list) => list.map((c) => (c.id === editingId ? res.data : c)));
        } else {
          this.divisionContacts.update((list) => [...list, res.data]);
          this.adjustDivisionContactCount(divisionId, 1);
        }
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.toast.error(extractApiError(err).message);
      },
    });
  }

  private refreshExpandedDivisionContacts(): void {
    const divisionId = this.expandedDivisionId();
    if (!divisionId) return;
    this.contactService.list({ customerId: this.id, divisionId, pageSize: 100 }).subscribe({
      next: (res) => { if (res.success) this.divisionContacts.set(res.data.items); },
      error: () => undefined,
    });
  }

  protected makeDivisionContactPrimary(contact: Contact): void {
    this.contactService.update(contact.id, { isPrimary: true }).subscribe({
      next: (res) => {
        if (res.success) {
          this.toast.success(`${contact.contactName} is now this division's primary contact.`);
          this.refreshExpandedDivisionContacts();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeDivisionContact(contact: Contact): void {
    confirmDialog(this.dialog, { title: 'Delete contact', message: `Delete ${contact.contactName}?`, confirmLabel: 'Delete', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.contactService.delete(contact.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.divisionContacts.update((list) => list.filter((c) => c.id !== contact.id));
            if (contact.divisionId) this.adjustDivisionContactCount(contact.divisionId, -1);
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Contacts ---------------- */

  protected startAddContact(role: ContactRole = 'GENERAL'): void {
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
      : this.contactService.create({ ...payload, customerId: this.id, isPrimary: false, isActive: true });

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
        if (res.success) {
          this.toast.success(`${contact.contactName} is now the primary contact.`);
          this.load();
        } else {
          this.toast.error(res.error.message);
        }
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeContact(contact: Contact): void {
    confirmDialog(this.dialog, {
      title: 'Delete contact',
      message: contact.isPrimary
        ? `Delete ${contact.contactName}? Another contact will be promoted to primary.`
        : `Delete ${contact.contactName}?`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.contactService.delete(contact.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Contact deleted.');
            this.load();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  /* ---------------- Bank details ---------------- */

  protected startAddBank(): void {
    this.addingBank.set(true);
    this.editingBankId.set(null);
    this.bankName = '';
    this.bankBranch = '';
    this.bankAccountName = '';
    this.bankAccountNumber = '';
    this.bankIfsc = '';
    this.bankAccountType = 'CURRENT';
  }

  protected saveBankDetail(): void {
    if (!this.bankName.trim() || !this.bankAccountNumber.trim()) {
      this.toast.error('Bank name and account number are required.');
      return;
    }
    const payload = {
      bankName: this.bankName.trim(),
      branch: this.bankBranch.trim() || undefined,
      accountName: this.bankAccountName.trim() || undefined,
      accountNumber: this.bankAccountNumber.trim(),
      ifsc: this.bankIfsc.trim() || undefined,
      accountType: this.bankAccountType,
    };
    this.busy.set(true);
    this.bankDetailService.create(this.id, { ...payload, isPrimary: this.bankDetails().length === 0, isActive: true }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.success) {
          this.toast.success('Bank account added.');
          this.addingBank.set(false);
          this.loadBankDetails();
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

  protected makeBankPrimary(bank: BankDetail): void {
    this.bankDetailService.update(bank.id, { isPrimary: true }).subscribe({
      next: (res) => {
        if (res.success) { this.toast.success(`${bank.bankName} is now the primary account.`); this.loadBankDetails(); }
        else this.toast.error(res.error.message);
      },
      error: (err: unknown) => this.toast.error(extractApiError(err).message),
    });
  }

  protected removeBankDetail(bank: BankDetail): void {
    confirmDialog(this.dialog, { title: 'Remove bank account', message: `Remove the ${bank.bankName} account?`, confirmLabel: 'Remove', danger: true }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.bankDetailService.delete(bank.id).subscribe({
        next: (res) => {
          if (res.success) { this.toast.success('Bank account removed.'); this.loadBankDetails(); }
          else this.toast.error(res.error.message);
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }

  protected removeCustomer(): void {
    const current = this.customer();
    if (!current) return;
    confirmDialog(this.dialog, {
      title: 'Delete customer',
      message: `Delete ${current.customerName} (${current.customerCode})? Its contacts go with it.`,
      confirmLabel: 'Delete',
      danger: true,
    }).subscribe((confirmed) => {
      if (!confirmed) return;
      this.customerService.delete(this.id).subscribe({
        next: (res) => {
          if (res.success) {
            this.toast.success('Customer deleted.');
            this.back();
          } else {
            this.toast.error(res.error.message);
          }
        },
        error: (err: unknown) => this.toast.error(extractApiError(err).message),
      });
    });
  }
}
