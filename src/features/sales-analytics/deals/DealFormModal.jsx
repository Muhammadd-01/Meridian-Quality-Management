import React from 'react';
import Modal from '../../../components/ui/Modal';

export const DEAL_FORM_STAGES = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'];

export const emptyDealForm = {
  name: '', company: '', contact: '', owner: '', value: '', stage: 'Qualified', probability: 50,
  expectedClose: '', status: 'Active', tags: '', notes: '',
};

/** Form values (all text) -> the fields stored on a deal. */
export const dealFromForm = (form) => ({
  ...form,
  value: Number(form.value),
  probability: Number(form.probability),
  tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
});

/** The one deal form: used to add and edit deals, and to convert a lead into a deal. */
export default function DealFormModal({ isOpen, onClose, onSubmit, title, submitLabel, form, setForm, intro = null }) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="deals-submit-form" className="btn-primary">{submitLabel}</button>
        </>
      }
    >
      <form id="deals-submit-form" onSubmit={onSubmit} className="space-y-4">
        {intro}
        <div>
          <label htmlFor="deals-field-1" className="form-label">Deal Title *</label>
          <input id="deals-field-1"
            type="text"
            required
            className="form-input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Apex Industrial — ISO 9001 Full Rollout"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="deals-field-2" className="form-label">Client Company *</label>
            <input id="deals-field-2"
              type="text"
              required
              className="form-input"
              value={form.company}
              onChange={(e) => setForm({ ...form, company: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="deals-field-3" className="form-label">Contact Person</label>
            <input id="deals-field-3"
              type="text"
              className="form-input"
              value={form.contact}
              onChange={(e) => setForm({ ...form, contact: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="deals-field-4" className="form-label">Contract Value (SAR)</label>
            <input id="deals-field-4"
              type="number"
              min="0"
              className="form-input"
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="deals-field-5" className="form-label">Stage</label>
            <select id="deals-field-5"
              className="form-select"
              value={form.stage}
              onChange={(e) => setForm({ ...form, stage: e.target.value })}
            >
              {DEAL_FORM_STAGES.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="deals-field-6" className="form-label">Probability (%)</label>
            <input id="deals-field-6"
              type="number"
              min="0"
              max="100"
              className="form-input"
              value={form.probability}
              onChange={(e) => setForm({ ...form, probability: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="deals-field-7" className="form-label">Deal Owner</label>
            <input id="deals-field-7"
              type="text"
              className="form-input"
              value={form.owner}
              onChange={(e) => setForm({ ...form, owner: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="deals-field-8" className="form-label">Expected Close Date</label>
            <input id="deals-field-8"
              type="date"
              className="form-input"
              value={form.expectedClose}
              onChange={(e) => setForm({ ...form, expectedClose: e.target.value })}
            />
          </div>
        </div>

        <div>
          <label htmlFor="deals-field-9" className="form-label">Tags (comma separated)</label>
          <input id="deals-field-9"
            type="text"
            className="form-input"
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
          />
        </div>

        <div>
          <label htmlFor="deals-field-10" className="form-label">Notes & Scope</label>
          <textarea id="deals-field-10"
            rows={2}
            className="form-input"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </div>
      </form>
    </Modal>
  );
}
