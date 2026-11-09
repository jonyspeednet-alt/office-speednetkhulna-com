import React from 'react';

const SupportVerificationManual = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="sv-manual-backdrop" role="dialog" aria-modal="true" aria-labelledby="sv-manual-title" onClick={onClose}>
      <div className="sv-manual-modal" onClick={(event) => event.stopPropagation()}>
        <div className="sv-manual-header">
          <div>
            <span className="sv-manual-kicker">USER MANUAL</span>
            <h2 id="sv-manual-title">ব্যবহারকারী ম্যানুয়াল — Verification Call (যাচাইকরণ কল)</h2>
            <p>এই পেজের প্রতিটি ফিচার ও অপশন কীভাবে কাজ করে, তার বিস্তারিত বাংলা নির্দেশিকা।</p>
          </div>
          <button type="button" className="sv-manual-close" onClick={onClose} aria-label="Close manual">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>

        <div className="sv-manual-body">
          <section>
            <h3>১. পেজের সারসংক্ষেপ (Overview)</h3>
            <p>
              Verification Call পেজটি সাপোর্ট টিকিট সমাধানের পর গ্রাহককে কল করে যাচাইকরণ
              (verification) সম্পন্ন করার জন্য ব্যবহৃত হয়। এখানে কল কিউ (queue), ফলো-আপ,
              দৈনিক/মাসিক রিপোর্ট, কল ব্রেকডাউন এবং সম্পন্ন কলের রিপোর্ট একসাথে দেখা যায়।
            </p>
            <ul>
              <li><strong className="font-semibold">Eligible</strong>: যাচাইকরণের জন্য যোগ্য টিকিটের সংখ্যা।</li>
              <li><strong className="font-semibold">Completed</strong>: যাচাইকরণ সম্পন্ন হয়েছে এমন টিকিট।</li>
              <li><strong className="font-semibold">Verification pending</strong>: এখনো যাচাইকরণ বাকি।</li>
              <li><strong className="font-semibold">In progress</strong>: কল চলমান (in progress)।</li>
              <li><strong className="font-semibold">Completion rate</strong>: সম্পন্ন টিকিটের শতাংশ।</li>
            </ul>
            <p>
              ক্যাটাগরি অনুযায়ী অগ্রগতি (Shifting, New Connection, QC, Slow Connection, No Connection, ONU LOSS, Router Configure ইত্যাদি সকল সমস্যা ক্যাটাগরি) প্রগ্রেস প্যানেলে
              <strong className="font-semibold">সম্পন্ন / যোগ্য</strong> আকারে দেখানো হয়।
            </p>
          </section>

          <section>
            <h3>২. হেডার ও প্রগ্রেস প্যানেল</h3>
            <ul>
              <li><strong className="font-semibold">হেডার টাইটেল</strong>: &quot;Verification Call / যাচাইকরণ কল&quot;।</li>
              <li><strong className="font-semibold">QUEUE SCOPE</strong>: বর্তমানে &quot;All solved tickets&quot; (সকল সমাধানকৃত টিকিট)।</li>
              <li><strong className="font-semibold">TEAM PROGRESS bar</strong>: সম্পন্ন/যোগ্য টিকিট ও কমপ্লিশন রেট দেখায়।</li>
              <li><strong className="font-semibold">KPI কার্ড</strong>: Eligible, Completed, Verification pending, In progress, Completion rate।</li>
            </ul>
          </section>

          <section>
            <h3>৩. ট্যাবসমূহ (Tabs)</h3>
            <p>পেজের উপরে ৬টি ট্যাব আছে। প্রতিটি ট্যাব আলাদা ভিউ দেখায়।</p>
            <ul>
              <li><strong className="font-semibold">Tickets awaiting verification</strong>: যে টিকিটগুলোর এখনো কোনো কল অ্যাটেম্পট নেই, সেগুলো সবচেয়ে পুরোনো (oldest first) ক্রমে দেখায়।</li>
              <li><strong className="font-semibold">Call follow-up</strong>: যে টিকিটে আগে কল করা হয়েছে কিন্তু যাচাইকরণ সম্পন্ন হয়নি, সেগুলো এখানে থাকে যতক্ষণ না সম্পন্ন হয়।</li>
              <li><strong className="font-semibold">Daily Report</strong>: নির্দিষ্ট একদিনের কর্মীভিত্তিক কল রিপোর্ট (বাংলাদেশ স্থানীয় সময়)।</li>
              <li><strong className="font-semibold">Monthly Report</strong>: নির্দিষ্ট মাসের কর্মীভিত্তিক কল রিপোর্ট।</li>
              <li><strong className="font-semibold">Call Breakdown</strong>: মাসভিত্তিক অফিস ও কর্মী অনুযায়ী কল ব্রেকডাউন।</li>
              <li><strong className="font-semibold">Call Report</strong>: সম্পন্ন যাচাইকরণের উত্তর, ফিডব্যাক ও কল ইতিহাসের অডিট ট্রেইল।</li>
            </ul>
            <p><em className="font-italic">দ্রষ্টব্য: Daily/Monthly/Breakdown/Call Report ট্যাবে প্রগ্রেস প্যানেল ও KPI কার্ড লুকানো থাকে।</em></p>
          </section>

          <section>
            <h3>৪. কিউ (Queue) ট্যাবের ফিল্টার</h3>
            <p>কিউ ট্যাবে (Tickets awaiting / Call follow-up) নিচের ফিল্টারগুলো পাওয়া যায়:</p>
            <ul>
              <li><strong className="font-semibold">Problem Category (ক্যাটাগরি চিপ ও ড্রপডাউন)</strong>: &quot;All categories&quot; অথবা সাপোর্ট টিকিটের মতো সকল সমস্যা ক্যাটাগরি (Shifting, New Connection, QC Support, Slow Connection, No Connection, ONU LOSS, Router Configure, Frequently Disconnect, TV issue, DHCP Connection, Password Change, On-Call Support ইত্যাদি)। প্রতিটি চিপে যোগ্য টিকিটের লাইভ সংখ্যা দেখায়। ক্লিক করলে বা ফিল্টার ড্রপডাউন থেকে নির্বাচন করলে সেই ক্যাটাগরির টিকিট ফিল্টার হয়।</li>
              <li><strong className="font-semibold">Office / Branch (অফিস/শাখা)</strong>: ড্রপডাউন থেকে নির্দিষ্ট অফিস নির্বাচন; &quot;All offices&quot; ডিফল্ট।</li>
              <li><strong className="font-semibold">Search ticket or customer</strong>: টিকিট নম্বর, গ্রাহকের নাম বা ফোন দিয়ে সার্চ (৩০০ms debounce)। ক্লিয়ার (×) বাটন দিয়ে মুছে ফেলা যায়।</li>
              <li><strong className="font-semibold">Solved from / Solved to</strong>: সমাধানের তারিখ রেঞ্জ ফিল্টার (date picker)। from &amp;gt; to হলে সতর্কতা দেখায় এবং কিউ লোড হয় না।</li>
              <li><strong className="font-semibold">Verification status</strong>: All active states / Verification pending / In progress।</li>
              <li><strong className="font-semibold">Reset</strong>: সকল ফিল্টার একসাথে ক্লিয়ার করে প্রথম পেজে ফেরত নিয়ে যায়। কোনো ফিল্টার সক্রিয় না থাকলে ডিজেবল।</li>
              <li><strong className="font-semibold">Refresh</strong>: কিউ পুনরায় লোড করে।</li>
            </ul>
            <p className="sv-manual-note">
              ফিল্টারগুলো সার্ভার-সাইডে প্রয়োগ হয়, তাই সম্পূর্ণ কিউ-তে কাজ করে।
            </p>
          </section>

          <section>
            <h3>৫. কিউ টেবিল ও কলাম</h3>
            <p>কিউ টেবিলের কলামগুলো:</p>
            <ul>
              <li><strong className="font-semibold">Complaint No</strong>: কমপ্লেইন নম্বর (অথবা ফোন) + কপি বাটন।</li>
              <li><strong className="font-semibold">Ticket / Category</strong>: টিকিট লিংক (ক্লিক করলে টিকিট মোডাল খোলে), ক্যাটাগরি, On-Call Support ব্যাজ (যদি থাকে)।</li>
              <li><strong className="font-semibold">Customer / Phone</strong>: গ্রাহকের নাম; কলের অনুমতি থাকলে ফোন নম্বর দেখায়।</li>
              <li><strong className="font-semibold">Office</strong>: অফিস/শাখা নাম।</li>
              <li><strong className="font-semibold">Solved</strong>: টিকিট সমাধানের তারিখ।</li>
              <li><strong className="font-semibold">Latest attempt / Caller</strong>: সর্বশেষ কলের কলারের নাম, ফলাফল (outcome), সময় ও নোট। কোনো অ্যাটেম্পট না থাকলে &quot;No attempt yet&quot;।</li>
              <li><strong className="font-semibold">Call state</strong>: Verification pending / In progress / Verified + অ্যাটেম্পট সংখ্যা।</li>
              <li><strong className="font-semibold">Action</strong>: Start/Resume call, Log outcome, Save outcome, Cancel।</li>
            </ul>
          </section>

          <section>
            <h3>৬. কল অ্যাকশন (Start / Resume / Log outcome)</h3>
            <ul>
              <li><strong className="font-semibold">Start call (শুরু)</strong>: নতুন কল শুরু করে; সার্ভার একটি attempt ID ফেরত দেয় এবং যাচাইকরণ ফর্ম মোডাল খোলে।</li>
              <li><strong className="font-semibold">Resume call</strong>: যে কল in progress আছে, সেটি আবার খোলার জন্য।</li>
              <li><strong className="font-semibold">Log outcome</strong>: in progress কলের ফলাফল লগ করার ফর্ম খোলে (কেবল in progress কলে দেখায়)।</li>
              <li><strong className="font-semibold">Save outcome</strong>: নির্বাচিত outcome + নোট (ঐচ্ছিক, সর্বোচ্চ ১০০০ অক্ষর) সংরক্ষণ করে। সংরক্ষণের পর কিউ ও রিপোর্ট রিফ্রেশ হয়।</li>
              <li><strong className="font-semibold">Cancel</strong>: আউটকাম ফর্ম বন্ধ করে।</li>
            </ul>
            <p>
              কল শুরু করতে অনুমতি (can_call) থাকতে হবে; না থাকলে &quot;Read-only access&quot; দেখায় এবং বাটন ডিজেবল থাকে।
            </p>
            <p>
              যদি অন্য অপারেটর কল ক্লেইম করে ফেলে, তাহলে &quot;This call was claimed by another operator.&quot; কনফ্লিক্ট মেসেজ দেখায়।
            </p>
          </section>

          <section>
            <h3>৭. Outcome অপশন</h3>
            <p>কলের ফলাফল (outcome) নির্বাচনের অপশন:</p>
            <ul>
              <li><strong className="font-semibold">No answer</strong>: গ্রাহক রিসিভ করেনি।</li>
              <li><strong className="font-semibold">Busy</strong>: লাইন ব্যস্ত।</li>
              <li><strong className="font-semibold">Callback requested</strong>: গ্রাহক পরে কলব্যাক চেয়েছেন।</li>
              <li><strong className="font-semibold">Wrong number</strong>: ভুল নম্বর।</li>
            </ul>
            <p>
              Report ট্যাবে আরও outcome আছে: Verified, Verification pending, In progress, Cancelled, Incomplete call, Abandoned।
            </p>
          </section>

          <section>
            <h3>৮. যাচাইকরণ ফর্ম মোডাল (Verification Modal)</h3>
            <p>
              Start/Resume call করলে একটি মোডাল খোলে যেখানে টিকিটের তথ্য ও যাচাইকরণ প্রশ্ন (question set)
              দেখানো হয়।
            </p>
            <ul>
              <li><strong className="font-semibold">টিকিট তথ্য</strong>: টিকিট নম্বর, ক্যাটাগরি, বিষয়/বিবরণ, অবস্থা, খোলার সময় ও কর্তৃক।</li>
              <li><strong className="font-semibold">Resolution Summary / Report</strong>: সমাধানের নোট (যদি থাকে)।</li>
              <li><strong className="font-semibold">Work report</strong>: কাজের রিপোর্ট তালিকা।</li>
              <li><strong className="font-semibold">যাচাইকরণ প্রশ্ন</strong>: ক্যাটাগরি অনুযায়ী প্রশ্নসেট (হ্যাঁ/না বা রেটিং)।</li>
              <li><strong className="font-semibold">ফিডব্যাক/মতামত</strong>: গ্রাহকের মতামত লেখার ঘর।</li>
              <li><strong className="font-semibold">সংশোধন (Edit)</strong>: আগের যাচাইকরণ থাকলে &quot;সংশোধন&quot; বাটন দিয়ে সম্পাদনা করা যায়; &quot;পরিবর্তন বাতিল&quot; দিয়ে বাতিল।</li>
              <li><strong className="font-semibold">সংরক্ষণ</strong>: &quot;যাচাইকরণ সম্পন্ন করুন&quot; / &quot;সংশোধন সংরক্ষণ&quot; / &quot;কলের ফলাফল সংরক্ষণ&quot;। সকল প্রশ্নের উত্তর না দিলে কেবল outcome সেভ করা যায়।</li>
              <li><strong className="font-semibold">কল বাতিল</strong>: in-progress কল বাতিল করে (attempt ID থাকলে)।</li>
              <li><strong className="font-semibold">Attempt history (sidebar)</strong>: টিকিটের পূর্ববর্তী কল ইতিহাস।</li>
            </ul>
            <p>
              টিকিট লিংকে ক্লিক করলে সাধারণ টিকিট মোডাল খোলে (view/edit)।
            </p>
          </section>

          <section>
            <h3>৯. কপি করা (Copy)</h3>
            <ul>
              <li><strong className="font-semibold">Complaint No কপি বাটন</strong>: কমপ্লেইন নম্বর (অথবা ফোন) ক্লিপবোর্ডে কপি করে; সফল হলে চেক আইকন দেখায়।</li>
              <li>কপি ব্যর্থ হলে লাল মেসেজ দেখায়।</li>
            </ul>
          </section>

          <section>
            <h3>১০. Pagination (পেজিনেশন)</h3>
            <ul>
              <li>প্রতি পেজে ২০টি রেকর্ড (PAGE_SIZE)।</li>
              <li><strong className="font-semibold">Previous / Next</strong> বাটন ও &quot;Page X of Y&quot; দেখায়।</li>
              <li>&quot;Showing from–to of total&quot; রেঞ্জ দেখায়।</li>
              <li>ডেটা লোড হওয়ার সময় বাটন ডিজেবল।</li>
            </ul>
          </section>

          <section>
            <h3>১১. Daily Report (দৈনিক রিপোর্ট)</h3>
            <ul>
              <li><strong className="font-semibold">Report date</strong>: তারিখ নির্বাচন (date picker)। বাংলাদেশ স্থানীয় সময়ে কল গণনা হয়।</li>
              <li><strong className="font-semibold">টেবিল</strong>: Employee office (শুধু breakdown-এ), Employee, Total calls, Tickets, এবং outcome কলাম (Completed, No answer, Busy, Callback requested, Wrong number, Incomplete call)।</li>
              <li>প্রতিটি শুরু হওয়া কল আলাদাভাবে গণনা হয় (retry ও in-progress সহ)।</li>
              <li>কোনো কল না থাকলে &quot;No call attempts found&quot;।</li>
            </ul>
          </section>

          <section>
            <h3>১২. Monthly Report (মাসিক রিপোর্ট) ও এক্সপোর্ট</h3>
            <ul>
              <li><strong className="font-semibold">Report month</strong>: মাস নির্বাচন (month picker)।</li>
              <li><strong className="font-semibold">Download full month CSV</strong>: পুরো মাসের সকল কলের বিস্তারিত CSV ডাউনলোড করে (monthly backup)। লোডিং অবস্থায় &quot;Preparing backup&amp;#8230;&quot; দেখায়।</li>
              <li>সফল হলে &quot;Downloaded all call attempts for YYYY-MM&quot; মেসেজ দেখায়।</li>
            </ul>
          </section>

          <section>
            <h3>১৩. Call Breakdown (কল ব্রেকডাউন)</h3>
            <ul>
              <li>মাসভিত্তিক অফিস ও কর্মী অনুযায়ী কলের ব্রেকডাউন দেখায়।</li>
              <li><strong className="font-semibold">Employee office</strong> কলাম অতিরিক্ত দেখায়।</li>
              <li>এক্সপোর্ট বাটন নেই (শুধু Monthly/Report ট্যাবে)।</li>
            </ul>
          </section>

          <section>
            <h3>১৪. Call Report ট্যাব (অডিট ট্রেইল)</h3>
            <p>সম্পন্ন যাচাইকরণের উত্তর, ফিডব্যাক ও কল ইতিহাস রিভিউ করার জন্য।</p>
            <p><strong className="font-semibold">ফিল্টার:</strong></p>
            <ul>
              <li><strong className="font-semibold">Search ticket or customer</strong>: টিকিট, গ্রাহক, ক্যাটাগরি বা ফোন দিয়ে সার্চ।</li>
              <li><strong className="font-semibold">Activity from / Activity to</strong>: কার্যকলাপের তারিখ রেঞ্জ। from &amp;gt; to হলে সতর্কতা।</li>
              <li><strong className="font-semibold">Category</strong>: All categories বা নির্দিষ্ট ক্যাটাগরি (Shifting/New Connection/QC/Support)।</li>
              <li><strong className="font-semibold">Latest caller ID</strong>: কলারের আইডি দিয়ে ফিল্টার (সংখ্যা)।</li>
              <li><strong className="font-semibold">Outcome</strong>: All outcomes বা নির্দিষ্ট outcome (Verified, Verification pending, In progress, No answer, Busy, Callback requested, Wrong number, Cancelled, Incomplete call, Abandoned)।</li>
              <li><strong className="font-semibold">Reset</strong>: সকল ফিল্টার ক্লিয়ার।</li>
              <li><strong className="font-semibold">Refresh</strong>: রিপোর্ট পুনরায় লোড।</li>
            </ul>
            <p><strong className="font-semibold">টেবিল কলাম:</strong></p>
            <ul>
              <li><strong className="font-semibold">Ticket / Customer</strong>: টিকিট লিংক + গ্রাহকের নাম।</li>
              <li><strong className="font-semibold">Complaint No</strong>: কমপ্লেইন নম্বর + কপি বাটন।</li>
              <li><strong className="font-semibold">Category / Office</strong>: ক্যাটাগরি + অফিস।</li>
              <li><strong className="font-semibold">Outcome</strong>: ফলাফল ব্যাজ।</li>
              <li><strong className="font-semibold">Verification answers</strong>: উত্তরের সারসংক্ষেপ (প্রথম ২টি + &quot;View N more&quot; বিস্তারিত)।</li>
              <li><strong className="font-semibold">Call note / feedback</strong>: কল নোট বা ফিডব্যাক।</li>
              <li><strong className="font-semibold">Latest caller / activity</strong>: কলারের নাম + কার্যকলাপের সময়।</li>
              <li><strong className="font-semibold">Attempts / record</strong>: অ্যাটেম্পট সংখ্যা, Correction/Legacy ফ্ল্যাগ, অ্যাটেম্পট ইতিহাস।</li>
            </ul>
            <p>
              <strong className="font-semibold">Export filtered CSV</strong>: ফিল্টার করা সকল রেকর্ড (পেজিনেশন ছাড়া) CSV হিসেবে ডাউনলোড করে।
              ফোন নম্বর এক্সপোর্টে অন্তর্ভুক্ত হয় না (গোপনীয়তা)। সর্বোচ্চ ১০০০ পেজ পর্যন্ত লোড করে; বেশি হলে এরর।
            </p>
          </section>

          <section>
            <h3>১৫. Answer Summary (উত্তর সারসংক্ষেপ)</h3>
            <ul>
              <li>প্রথম ২টি প্রশ্ন-উত্তর সরাসরি দেখায়।</li>
              <li>আরও থাকলে &quot;View N more&quot; ড্রপডাউনে বিস্তারিত দেখা যায়।</li>
              <li>কোনো উত্তর না থাকলে &quot;No answers recorded&quot;।</li>
            </ul>
          </section>

          <section>
            <h3>১৬. Attempt History (কল ইতিহাস)</h3>
            <ul>
              <li>প্রতিটি অ্যাটেম্পটের outcome, কলার, শুরু/শেষ সময় ও নোট দেখায়।</li>
              <li>সর্বশেষ কল প্রথমে দেখায় (নতুন → পুরোনো)।</li>
              <li>Historical verification (পুরোনো রেকর্ড) এ অ্যাটেম্পট ট্র্যাক না থাকলে &quot;Historical verification; call attempts not tracked&quot; দেখায়।</li>
              <li>কোনো অ্যাটেম্পট না থাকলে &quot;No call attempts are recorded for this ticket.&quot;।</li>
            </ul>
          </section>

          <section>
            <h3>১৭. স্ট্যাটাস ব্যাজ ও ফ্ল্যাগ</h3>
            <ul>
              <li><strong className="font-semibold">Call state badge</strong>: Verification pending (ঘড়ি), In progress (ফোন), Verified (চেক)।</li>
              <li><strong className="font-semibold">Outcome badge</strong>: ফলাফল অনুযায়ী রঙিন ব্যাজ।</li>
              <li><strong className="font-semibold">On-Call Support ব্যাজ</strong>: যে টিকিট on-call support হিসেবে চিহ্নিত, সেখানে দেখায়।</li>
              <li><strong className="font-semibold">Correction ফ্ল্যাগ</strong>: সংশোধিত রেকর্ড হলে &quot;Correction&quot; ট্যাগ।</li>
              <li><strong className="font-semibold">Legacy ফ্ল্যাগ</strong>: পুরোনো ফরম্যাটের রেকর্ড হলে &quot;Legacy&quot; ট্যাগ।</li>
            </ul>
          </section>

          <section>
            <h3>১৮. অনুমতি (Permission) ও Read-only</h3>
            <ul>
              <li>কিউ/রিপোর্ট দেখতে <code className="font-mono">support.ticket.view</code> অনুমতি লাগে।</li>
              <li>কল শুরু/শেষ করতে <code className="font-mono">can_call</code> অনুমতি লাগে; না থাকলে কেবল দেখা যায় (read-only)।</li>
              <li>অনুমতি না থাকলে &quot;Permission denied&quot; / &quot;restricted&quot; মেসেজ দেখায়।</li>
              <li>৪০১/৪০৩ এররে server-এর আসল করণীয় message দেখায়—যেমন temporary password বদলানো, নতুন করে sign in করা, অথবা প্রয়োজনীয় permission নেওয়া।</li>
            </ul>
          </section>

          <section>
            <h3>১৯. ত্রুটি ও অবস্থা (States)</h3>
            <ul>
              <li><strong className="font-semibold">Loading</strong>: &quot;Loading call queue&amp;#8230;&quot; / &quot;Loading call report&amp;#8230;&quot; স্পিনার।</li>
              <li><strong className="font-semibold">Empty</strong>: কিউ খালি হলে &quot;The verification queue is clear&quot;।</li>
              <li><strong className="font-semibold">Validation</strong>: তারিখ রেঞ্জ ভুল হলে সতর্কতা।</li>
              <li><strong className="font-semibold">Error</strong>: লোড ব্যর্থ হলে &quot;Retry&quot; বাটন।</li>
              <li><strong className="font-semibold">Conflict</strong>: অন্য অপারেটর কল নিয়ে নিলে কনফ্লিক্ট মেসেজ।</li>
            </ul>
          </section>

          <section>
            <h3>২০. টিপস</h3>
            <ul>
              <li>কিউ &quot;oldest first&quot; ক্রমে সাজানো, তাই পুরোনো টিকিট আগে প্রসেস করুন।</li>
              <li>Follow-up ট্যাবে ব্যর্থ/অসম্পূর্ণ কলগুলো থাকে; সেগুলো সম্পন্ন না হওয়া পর্যন্ত সেখানে থাকবে।</li>
              <li>Report CSV এক্সপোর্টে ফোন নম্বর বাদ দেওয়া হয় (গোপনীয়তা)।</li>
              <li>Monthly backup CSV-তে পুরো মাসের সকল কলের বিস্তারিত থাকে।</li>
              <li>কল শুরু করলে attempt ID সার্ভার থেকে আসে; না আসলে এরর দেখায়।</li>
            </ul>
          </section>
        </div>

        <div className="sv-manual-footer">
          <button type="button" className="sv-button sv-button--quiet" onClick={onClose}>
            <i className="fa-solid fa-check" aria-hidden="true" /> বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};

export default SupportVerificationManual;
