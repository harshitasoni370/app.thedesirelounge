// ---- API types ----

export type PortionType = "regular" | "half" | "full";

export interface PortionOption {
  value: PortionType;
  label: string;
  price: number;
}

export interface MatchedItem {
  menu_item_id: string;
  item_name: string;
  quantity: number;
  rate: number;
  amount: number;
  description?: string;
  food_types: string[];
  preparation_minutes?: number;
  image_path?: string;
  basePrice?: number;
  halfPrice?: number;
  fullPrice?: number;
}

// Assumed to look like a matched item. Adjust if your backend differs.
export interface ApiCandidate {
  menu_item_id: string;
  item_name: string;
  rate?: number;
  description?: string;
  image_path?: string;
  price?: number;
}

export interface ApiOrderItem {
  item_name: string;
  quantity: number;
  special_instructions: string;
  match_status: "matched" | "unmatched" | "ambiguous" | string;
  clarification_question?: string;
  candidates?: ApiCandidate[];
  matched_item?: MatchedItem | null;
  requested_portion?: PortionType;
}

export interface AiOrderResponse {
  success: boolean;
  status: "success" | "partial_match" | string;
  items: ApiOrderItem[];
  total_quantity: number;
  subtotal: number;
  general_instructions: string;
  requires_customer_action: boolean;
  clarification_question: any;
  message: string;
  transcript?: string; // Add this property
}

// ---- UI types ----
export interface OrderItem {
  menuItemId: string;
  name: string;
  quantity: number;
  rate: number;
  amount: number;
  description?: string;
  imagePath?: string;
  specialInstructions: string;
  basePrice?: number;
  halfPrice?: number;
  fullPrice?: number;
  selectedPortion?: PortionType;
  portionOptions?: PortionOption[];
}

export interface Candidate {
  menuItemId: string;
  name: string;
  rate?: number;
  description?: string;
  imagePath?: string;
  price?: number;
}

export interface Clarification {
  id: string;
  requestedName: string; // what the customer typed, e.g. "paneer tikka"
  quantity: number;
  specialInstructions: string;
  message?: string; // backend question, shown only if there are candidates
  candidates: Candidate[];
}

export interface OrderPreviewProps {
  items: OrderItem[];
  clarifications: Clarification[];
  subtotal: number;
  generalInstructions?: string;
  onSelectCandidate: (clarificationId: string, candidate: Candidate) => void;
  onDismissClarification: (clarificationId: string) => void;
  onAddToCart?: () => void;
  onPortionChange: (index: number, portion: PortionType) => void;
  notices?: string[]; // New property for notices
}
