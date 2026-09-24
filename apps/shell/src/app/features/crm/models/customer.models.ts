import type { BankAccountType, ContactRole, CustomerStatus, PreferredContactMethod } from '@pon/shared';

/** Postgres `numeric` arrives as a string over JSON. */
type Numeric = string;

export interface Customer {
  id: string;
  customerCode: string;
  customerName: string;
  legalName: string | null;
  tradeName: string | null;
  shortCode: string | null;
  customerTypeId: string | null;
  industryId: string | null;
  originId: string | null;
  sectorId: string | null;
  companyName: string | null;

  email: string | null;
  mobile: string | null;
  phone: string | null;
  website: string | null;
  taxNumber: string | null;
  gstNumber: string | null;
  panNumber: string | null;

  // Contact Address
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  countryId: string | null;
  stateId: string | null;
  addressContactNumber: string | null;
  addressEmail: string | null;
  latitude: Numeric | null;
  longitude: Numeric | null;
  formattedAddress: string | null;
  placeId: string | null;

  // Factory Address
  factoryAddressLine1: string | null;
  factoryAddressLine2: string | null;
  factoryCity: string | null;
  factoryDistrict: string | null;
  factoryCountryId: string | null;
  factoryStateId: string | null;
  factoryPostalCode: string | null;
  factoryContactNumber: string | null;
  factoryEmail: string | null;
  factoryLatitude: Numeric | null;
  factoryLongitude: Numeric | null;
  factoryFormattedAddress: string | null;
  factoryPlaceId: string | null;

  territoryId: string | null;
  assignedTo: string | null;
  paymentTermId: string | null;
  currencyId: string | null;
  creditLimit: Numeric | null;
  /** The price list this account buys on; null means the tenant's default list. */
  priceListId: string | null;

  status: CustomerStatus;
  remarks: string | null;
  convertedFromLeadId: string | null;
  createdAt: string;
  updatedAt: string;

  // Resolved server-side so lists need no second request.
  customerTypeName?: string | null;
  industryName?: string | null;
  originName?: string | null;
  sectorName?: string | null;
  territoryName?: string | null;
  currencyCode?: string | null;
  paymentTermName?: string | null;
  paymentTermDays?: number | null;
  priceListName?: string | null;
  priceListCode?: string | null;
  contactCount?: number;
}

export interface CustomerDetail extends Customer {
  contacts: Contact[];
}

export interface Contact {
  id: string;
  customerId: string | null;
  leadId: string | null;
  divisionId: string | null;
  contactName: string;
  designation: string | null;
  department: string | null;
  contactRole: ContactRole;
  email: string | null;
  mobile: string | null;
  alternateMobile: string | null;
  whatsappNumber: string | null;
  preferredContactMethod: PreferredContactMethod | null;
  birthday: string | null;
  isPrimary: boolean;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  customerName?: string;
  customerCode?: string;
  leadName?: string;
}

export interface BankDetail {
  id: string;
  customerId: string;
  bankName: string;
  branch: string | null;
  accountName: string | null;
  /** Masked to the last 4 digits unless the viewer has CUSTOMER_BANK_MANAGE. */
  accountNumber: string;
  ifsc: string | null;
  swift: string | null;
  accountType: BankAccountType;
  upi: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CustomerDivision {
  id: string;
  customerId: string;
  divisionCode: string;
  divisionName: string;
  divisionType: string | null;
  addressLine1: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  countryId: string | null;
  stateId: string | null;
  districtId: string | null;
  latitude: Numeric | null;
  longitude: Numeric | null;
  formattedAddress: string | null;
  placeId: string | null;
  contactNumber: string | null;
  email: string | null;
  isActive: boolean;
  createdAt: string;
}

/** A division row enriched with its Lead/Opportunity counts, as returned by the Customer Detail Divisions-tab summary endpoint. */
export interface CustomerDivisionSummary extends CustomerDivision {
  leadCount: number;
  opportunityCount: number;
  /** How many contacts are held under this division — a division may have any number. */
  contactCount: number;
}
