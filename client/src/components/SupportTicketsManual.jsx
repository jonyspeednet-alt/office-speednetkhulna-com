import React from 'react';

const SupportTicketsManual = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="support-manual-backdrop" role="dialog" aria-modal="true" aria-labelledby="support-manual-title" onClick={onClose}>
      <div className="support-manual-modal" onClick={(event) => event.stopPropagation()}>
        <div className="support-manual-header">
          <div>
            <span className="support-manual-kicker">USER MANUAL</span>
            <h2 id="support-manual-title">ব্যবহারকারী ম্যানুয়াল — Support Tickets (সাপোর্ট টিকিট)</h2>
            <p>এই পেজের প্রতিটি ফিচার ও অপশন কীভাবে কাজ করে, তার বিস্তারিত বাংলা নির্দেশিকা।</p>
          </div>
          <button type="button" className="support-manual-close" onClick={onClose} aria-label="Close manual">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>

        <div className="support-manual-body">
          <section>
            <h3>১. পেজের সারসংক্ষেপ (Overview)</h3>
            <p>
              Support Tickets পেজটি গ্রাহকদের সমস্যা/অভিযোগের টিকিট তৈরি, দেখুন, সম্পাদনা, এবং ম্যানেজ করার জন্য ব্যবহৃত হয়।
            </p>
            <ul>
              <li><strong className="font-semibold">New Ticket</strong>: নতুন টিকিট তৈরি করতে।</li>
              <li><strong className="font-semibold">Filters</strong>: টিকিট ফিল্টার করতে।</li>
              <li><strong className="font-semibold">Ticket Table</strong>: টিকিটের তালিকা দেখতে।</li>
              <li><strong className="font-semibold">Ticket Modal</strong>: টিকিটের বিস্তারিত দেখতে।</li>
              <li><strong className="font-semibold">Pagination</strong>: পেজিনেশন নেভিগেশন।</li>
            </ul>
          </section>

          <section>
            <h3>২. হেডার ও নতুন টিকিট বাটন</h3>
            <ul>
              <li><strong className="font-semibold">হেডার টাইটেল</strong>: &quot;Support Tickets / সাপোর্ট টিকিট&quot;।</li>
              <li><strong className="font-semibold">New Ticket</strong>: নতুন টিকিট তৈরি করতে।</li>
            </ul>
          </section>

          <section>
            <h3>৩. ফিল্টার প্যানেল</h3>
            <p>টিকিট ফিল্টার করার জন্য নিচের ফিল্টারগুলো পাওয়া যায়:</p>
            <ul>
              <li><strong className="font-semibold">Category</strong>: ক্যাটাগরি নির্বাচন (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Zone</strong>: জোন নির্বাচন (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Assigned To</strong>: অ্যাসাইন করা ব্যক্তি (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Created By</strong>: টিকিট তৈরি করা ব্যক্তি (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Status</strong>: টিকিটের অবস্থা (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Priority</strong>: প্রাইরিটি (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">Search By</strong>: সার্চ অপশন (ড্রপডাউন)।</li>
              <li><strong className="font-semibold">From Date</strong>: শুরু তারিখ (date picker)।</li>
              <li><strong className="font-semibold">To Date</strong>: শেষ তারিখ (date picker)।</li>
              <li><strong className="font-semibold">Complaint No</strong>: কমপ্লেইন নম্বর (টেক্সট ইনপুট)।</li>
              <li><strong className="font-semibold">Search Query</strong>: সার্চ কোয়ারি (টেক্সট ইনপুট)।</li>
              <li><strong className="font-semibold">Close Date</strong>: ক্লোজ তারিখ (date picker)।</li>
              <li><strong className="font-semibold">Reset</strong>: সকল ফিল্টার একসাথে ক্লিয়ার করে প্রথম পেজে ফেরত নিয়ে যায়। কোনো ফিল্টার সক্রিয় না থাকলে ডিজেবল।</li>
              <li><strong className="font-semibold">Apply</strong>: ফিল্টার প্রয়োগ করে টেবিল আপডেট করে।</li>
            </ul>
          </section>

          <section>
            <h3>৪. টিকিট টেবিল ও কলাম</h3>
            <p>টিকিট টেবিলের কলামগুলো:</p>
            <ul>
              <li><strong className="font-semibold">Ticket No</strong>: টিকিট নম্বর (লিংক)।</li>
              <li><strong className="font-semibold">Customer</strong>: গ্রাহকের নাম (লিংক)।</li>
              <li><strong className="font-semibold">Subject</strong>: টিকিটের বিষয়।</li>
              <li><strong className="font-semibold">Category</strong>: ক্যাটাগরি।</li>
              <li><strong className="font-semibold">Zone</strong>: জোন।</li>
              <li><strong className="font-semibold">Assigned To</strong>: অ্যাসাইন করা ব্যক্তি।</li>
              <li><strong className="font-semibold">Created By</strong>: টিকিট তৈরি করা ব্যক্তি।</li>
              <li><strong className="font-semibold">Status</strong>: অবস্থা (ব্যাজ)।</li>
              <li><strong className="font-semibold">Priority</strong>: প্রাইরিটি (ব্যাজ)।</li>
              <li><strong className="font-semibold">Created At</strong>: তৈরি হওয়ার তারিখ।</li>
              <li><strong className="font-semibold">Closed At</strong>: ক্লোজ হওয়ার তারিখ।</li>
              <li><strong className="font-semibold">Actions</strong>: সম্পাদনা, অ্যাসাইন, ক্লোজ, রিইউপেন, ডিলিট।</li>
            </ul>
          </section>

          <section>
            <h3>৫. টিকিট মোডাল</h3>
            <p>টিকিট লিংকে ক্লিক করলে একটি মোডাল খোলে যেখানে টিকিটের বিস্তারিত তথ্য দেখা যায়:</p>
            <ul>
              <li><strong className="font-semibold">টিকিট তথ্য</strong>: টিকিট নম্বর, গ্রাহকের নাম, বিষয়, ক্যাটাগরি, জোন, অবস্থা, প্রাইরিটি, তৈরি হওয়ার তারিখ, ক্লোজ হওয়ার তারিখ, অ্যাসাইন করা ব্যক্তি, টিকিট তৈরি করা ব্যক্তি।</li>
              <li><strong className="font-semibold">Description</strong>: টিকিটের বিবরণ।</li>
              <li><strong className="font-semibold">Comments</strong>: টিকিটের কমেন্ট।</li>
              <li><strong className="font-semibold">Actions</strong>: সম্পাদনা, অ্যাসাইন, ক্লোজ, রিইউপেন, ডিলিট।</li>
            </ul>
          </section>

          <section>
            <h3>৬. Pagination (পেজিনেশন)</h3>
            <ul>
              <li>প্রতি পেজে ১০টি রেকর্ড (pageSize)।</li>
              <li><strong className="font-semibold">Previous / Next</strong> বাটন ও &quot;Page X of Y&quot; দেখায়।</li>
              <li>&quot;Showing from–to of total&quot; রেঞ্জ দেখায়।</li>
              <li>ডেটা লোড হওয়ার সময় বাটন ডিজেবল।</li>
            </ul>
          </section>

          <section>
            <h3>৭. অনুমতি (Permission)</h3>
            <ul>
              <li>টিকিট দেখতে <code className="font-mono">support.ticket.view</code> অনুমতি লাগে।</li>
              <li>টিকিট তৈরি করতে <code className="font-mono">support.ticket.create</code> অনুমতি লাগে।</li>
              <li>টিকিট সম্পাদনা করতে <code className="font-mono">support.ticket.edit</code> অনুমতি লাগে।</li>
              <li>টিকিট অ্যাসাইন করতে <code className="font-mono">support.ticket.assign</code> অনুমতি লাগে।</li>
              <li>টিকিট ক্লোজ করতে <code className="font-mono">support.ticket.close</code> অনুমতি লাগে।</li>
              <li>টিকিট রিইউপেন করতে <code className="font-mono">support.ticket.reopen</code> অনুমতি লাগে।</li>
              <li>টিকিট ডিলিট করতে <code className="font-mono">support.ticket.delete</code> অনুমতি লাগে।</li>
              <li>অনুমতি না থাকলে অ্যাকশন বাটন ডিজেবল হয়।</li>
            </ul>
          </section>

          <section>
            <h3>৮. ত্রুটি ও অবস্থা (States)</h3>
            <ul>
              <li><strong className="font-semibold">Loading</strong>: &quot;Loading tickets&amp;#8230;&quot; স্পিনার।</li>
              <li><strong className="font-semibold">Empty</strong>: কোনো টিকিট না থাকলে &quot;No tickets found&quot;।</li>
              <li><strong className="font-semibold">Error</strong>: লোড ব্যর্থ হলে &quot;Retry&quot; বাটন।</li>
            </ul>
          </section>

          <section>
            <h3>৯. টিপস</h3>
            <ul>
              <li>ফিল্টার প্রয়োগ করলে টেবিল আপডেট হয়।</li>
              <li>টিকিট লিংকে ক্লিক করলে টিকিট মোডাল খোলে।</li>
              <li>অ্যাকশন বাটন অনুমতি অনুযায়ী ডিজেবল/এনাবল হয়।</li>
              <li>পেজিনেশন ব্যবহার করে টিকিটের তালিকা নেভিগেট করুন।</li>
            </ul>
          </section>
        </div>

        <div className="support-manual-footer">
          <button type="button" className="support-button support-button--quiet" onClick={onClose}>
            <i className="fa-solid fa-check" aria-hidden="true" /> বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};

export default SupportTicketsManual;
