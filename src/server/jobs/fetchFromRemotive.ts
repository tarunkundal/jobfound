import { FetchJobInterface } from "@/types/jobs";

export async function fetchFromRemotive(role: string, location: string): Promise<FetchJobInterface[]> {
    const categoryMap: Record<string, string> = {
        "software engineer": "software-dev",
        "frontend engineer": "software-dev",
        "fullstack developer": "software-dev",
        "marketing": "marketing",
        "sales": "sales-business-dev",
    };
    const category = categoryMap[role.toLowerCase()] || "software-dev";

    const url = `https://remotive.com/api/remote-jobs?category=${category}`;

    console.log('Fetching from Remotive URL:', url);

    try {
        const res = await fetch(url);
        console.log('Remotive response status:', res.status);
        if (!res.ok) {
            const text = await res.text().catch(() => '');
            console.log('Remotive response text:', text);
            throw new Error(`remotive: unexpected status ${res.status} ${text}`);
        }
        const data = await res.json();
        console.log('Remotive jobs count:', data.jobs?.length || 0);

        if (!data?.jobs || !Array.isArray(data.jobs)) {
            throw new Error('remotive: no jobs array in response');
        }

        return data.jobs
            // .filter((job: any) => isWithin24Hours(job.publication_date))
            .map((job: any) => ({
                source: "remotive",
                title: job.title,
                company: job.company_name,
                companyUrl: job.url || null,
                location: job.candidate_required_location,
                url: job.url,
                salary: job.salary || null,
                description: job.description,
                postedAt: job.publication_date,
                workType: "Remote",
                externalId: job.id,
            }));
    } catch (err: any) {
        console.error("Error fetching from Remotive:", err);
        throw err instanceof Error ? err : new Error('remotive: unknown error');
    }
}
