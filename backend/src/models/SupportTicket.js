import mongoose from 'mongoose';

const ticketReplySchema = new mongoose.Schema(
  {
    senderRole: { type: String, enum: ['super_admin', 'owner'], required: true },
    senderName: { type: String, required: true },
    message: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const supportTicketSchema = new mongoose.Schema(
  {
    ticketId: { type: String, required: true, unique: true, index: true },
    businessId: { type: String, required: true, index: true },
    shopName: { type: String, default: '' },
    ownerName: { type: String, default: '' },
    subject: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['billing', 'technical', 'subscription', 'account', 'other'],
      default: 'other',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
    },
    description: { type: String, required: true },
    assignedTo: { type: String, default: '' },
    status: {
      type: String,
      enum: ['open', 'in_progress', 'waiting', 'resolved', 'closed'],
      default: 'open',
      index: true,
    },
    replies: { type: [ticketReplySchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model('SupportTicket', supportTicketSchema);
