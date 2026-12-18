export type AppView =
  | 'dashboard'
  | 'clients'
  | 'agenda'
  | 'financial'
  | 'evo'
  | 'services'
  | 'inventory'
  | 'engagement'
  | 'calculator'
  | 'settings';

export type AppointmentStatus =
  | 'Confirmado'
  | 'Aguardando confirmação'
  | 'Concluído'
  | 'Cancelado'
  | 'Não compareceu';

export type PaymentMethod =
  | 'Dinheiro'
  | 'Pix'
  | 'Cartão de débito'
  | 'Cartão de crédito'
  | 'Outros';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'staff';
  active: boolean;
  createdAt: string;
}

export interface DaySchedule {
  open: boolean;
  start: string;
  end: string;
  breakStart: string;
  breakEnd: string;
}

export interface BusinessHours {
  0: DaySchedule;
  1: DaySchedule;
  2: DaySchedule;
  3: DaySchedule;
  4: DaySchedule;
  5: DaySchedule;
  6: DaySchedule;
  daysOffDates: string[];
}

export interface SalonGoals {
  daily: number;
  weekly: number;
  monthly: number;
  annual: number;
}

export interface NotificationPrefs {
  upcomingAppointments: boolean;
  nearTimes: boolean;
  lowStock: boolean;
  goalsReached: boolean;
  pendingPayments: boolean;
  scheduleChanges: boolean;
}

export interface SalonSettings {
  salonName: string;
  slogan: string;
  phone: string;
  address: string;
  businessHours: BusinessHours;
  stockLowThreshold: number;
  loyaltyEnabled: boolean;
  loyaltyPointsPerReal: number;
  goals: SalonGoals;
  notifications: NotificationPrefs;
  evoAiTone: string;
  theme: 'light' | 'dark';
  lgpdNoticeEnabled: boolean;
  showRevenueOnDashboard: boolean;
}

export interface ClientUsualItem {
  name: string;
  price: number;
}

export interface Client {
  id: string;
  fullName: string;
  phone: string;
  preferences: string;
  hairType: string;
  usualServices: ClientUsualItem[];
  notes: string;
  birthday: string | null;
  loyaltyPoints: number;
  lastCutPhotoId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceProductUsage {
  productId: string;
  quantity: number;
}

export interface Service {
  id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  defaultProducts: ServiceProductUsage[];
  extraCost: number;
  notes: string;
  active: boolean;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact: string;
  productsSupplied: string;
  recordedPrices: string;
  notes: string;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  quantity: number;
  unit: string;
  minQuantity: number;
  purchasePrice: number;
  unitCost: number;
  supplierId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName?: string;
  type: 'entrada' | 'saida' | 'procedimento';
  quantity: number;
  unitCost: number;
  procedureId: string | null;
  supplierId: string | null;
  notes: string;
  createdAt: string;
}

export interface Appointment {
  id: string;
  clientId: string;
  clientName?: string;
  clientPhone?: string;
  serviceId: string | null;
  serviceName: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  status: AppointmentStatus;
  notes: string;
  reminderSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProcedureProductItem {
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  unitCost: number;
}

export interface Procedure {
  id: string;
  clientId: string;
  clientName?: string;
  appointmentId: string | null;
  name: string;
  date: string;
  productsUsed: ProcedureProductItem[];
  priceCharged: number;
  estimatedProductCost: number;
  technicalNotes: string;
  stockDeducted: boolean;
  createdAt: string;
}

export interface ColorFormula {
  id: string;
  clientId: string;
  procedureId: string | null;
  serviceType: string;
  date: string;
  productsUsed: string;
  brands: string;
  shadesNumbers: string;
  quantities: string;
  formula: string;
  notes: string;
  resultObtained: string;
  createdAt: string;
}

export interface PhotoRecord {
  id: string;
  clientId: string | null;
  clientName?: string;
  procedureId: string | null;
  category: string;
  photoRole: 'ultimo_corte' | 'antes' | 'depois' | 'procedimento' | 'inspiracao';
  title: string;
  description: string;
  procedureName: string;
  date: string;
  url: string;
  createdAt: string;
}

export interface BeforeAfterComparison {
  id: string;
  clientId: string;
  procedureName: string;
  date: string;
  beforePhotoId: string;
  afterPhotoId: string;
  notes: string;
  createdAt: string;
}

export interface FinancialTransaction {
  id: string;
  type: 'entrada' | 'saida';
  category: string;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  status: 'Pago' | 'Pendente';
  clientId: string | null;
  clientName?: string;
  appointmentId: string | null;
  procedureId: string | null;
  supplierId: string | null;
  date: string;
  createdAt: string;
}

export interface LoyaltyReward {
  id: string;
  title: string;
  pointsRequired: number;
  description: string;
  active: boolean;
  createdAt: string;
}

export interface LoyaltyRedemption {
  id: string;
  clientId: string;
  clientName?: string;
  rewardId: string;
  rewardTitle: string;
  pointsSpent: number;
  date: string;
  createdAt: string;
}

export interface Quote {
  id: string;
  clientId: string | null;
  clientName: string;
  items: Array<{
    type: 'service' | 'product';
    name: string;
    quantity: number;
    unitPrice: number;
  }>;
  discount: number;
  total: number;
  notes: string;
  date: string;
  createdAt: string;
}

export interface Review {
  id: string;
  clientId: string | null;
  clientName: string;
  serviceName: string;
  rating: number;
  comment: string;
  date: string;
  createdAt: string;
}

export interface Reminder {
  id: string;
  appointmentId: string | null;
  clientId: string | null;
  clientName?: string;
  type: 'atendimento' | 'confirmacao' | 'reagendamento' | 'proximo';
  scheduledFor: string;
  message: string;
  status: 'pendente' | 'dispensado' | 'concluido';
  createdAt: string;
}

export interface EvoConversation {
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
}

export interface EvoMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface AgendaProposedAction {
  action: 'create' | 'reschedule' | 'cancel' | 'update_status';
  summary: string;
  appointmentId?: string;
  clientId?: string;
  clientName?: string;
  serviceId?: string;
  serviceName?: string;
  date?: string;
  startTime?: string;
  durationMinutes?: number;
  status?: AppointmentStatus;
  notes?: string;
}

export interface AgendaAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  proposedAction?: AgendaProposedAction | null;
  actionConfirmed?: boolean;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  category: 'appointment' | 'stock' | 'payment' | 'goal' | 'schedule';
  title: string;
  detail: string;
  targetView: AppView;
  severity: 'info' | 'warning' | 'success';
}

export interface AiMemory {
  id: string;
  factKey: string;
  factText: string;
  category: string;
  sourceConversationId?: string | null;
  createdAt: string;
  updatedAt: string;
}
